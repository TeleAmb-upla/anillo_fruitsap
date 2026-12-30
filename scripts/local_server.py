#!/usr/bin/env python3
"""Servidor local de FruitSAP: sitio estático y publicación de vuelos."""

from __future__ import annotations

import hmac
import json
import secrets
import sys
import threading
import time
import traceback
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = REPO_ROOT / "scripts"
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from flight_catalog import browse_folder, describe_flight_path, list_flights  # noqa: E402
from publish_selected_flights import publish_flights  # noqa: E402
from scripts.data_prep.predio_registry import add_predio, list_predios  # noqa: E402

HOST = "127.0.0.1"
PORT = 8091
JOBS: dict[str, dict] = {}
JOBS_LOCK = threading.Lock()
RUN_LOCK = threading.Lock()
CURRENT_JOB_ID: str | None = None
FLIGHTS_TTL_S = 300
FLIGHTS_CACHE: dict = {"at": 0.0, "data": None}
FLIGHTS_LOCK = threading.Lock()
UPLOAD_PASSWORD = "fruitsap_2027"
UPLOAD_TOKENS: set[str] = set()
UPLOAD_LOCK = threading.Lock()
UPLOAD_PATHS = {"/api/flights", "/api/browse", "/api/flight", "/api/status", "/api/publish", "/api/predios"}


def cached_flights(refresh: bool = False) -> dict:
    """Listado de vuelos del NAS, reutilizado por unos minutos."""
    with FLIGHTS_LOCK:
        age = time.time() - FLIGHTS_CACHE["at"]
        if refresh or FLIGHTS_CACHE["data"] is None or age > FLIGHTS_TTL_S:
            FLIGHTS_CACHE["data"] = list_flights()
            FLIGHTS_CACHE["at"] = time.time()
        return FLIGHTS_CACHE["data"]


def _json_bytes(payload: dict, status: int = 200) -> tuple[int, bytes]:
    return status, json.dumps(payload, ensure_ascii=False).encode("utf-8")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(REPO_ROOT), **kwargs)

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def end_headers(self) -> None:
        # Revalida siempre: los datos cambian al publicar y un 304 es inmediato.
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _send(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path in UPLOAD_PATHS and not self._upload_ok():
            self._send(*_json_bytes({"error": "Escribe la clave para subir vuelos."}, 401), "application/json; charset=utf-8")
            return
        if parsed.path == "/api/flights":
            try:
                refresh = "refresh" in parse_qs(parsed.query)
                status, body = _json_bytes(cached_flights(refresh))
            except Exception as exc:
                status, body = _json_bytes({"error": str(exc)}, 500)
            self._send(status, body, "application/json; charset=utf-8")
            return
        if parsed.path == "/api/browse":
            try:
                query = parse_qs(parsed.query)
                folder = (query.get("path") or [""])[0]
                status, body = _json_bytes(browse_folder(folder or None))
            except Exception as exc:
                status, body = _json_bytes({"error": str(exc)}, 500)
            self._send(status, body, "application/json; charset=utf-8")
            return
        if parsed.path == "/api/flight":
            try:
                query = parse_qs(parsed.query)
                folder = (query.get("path") or [""])[0]
                status, body = _json_bytes(describe_flight_path(folder))
            except Exception as exc:
                status, body = _json_bytes({"error": str(exc)}, 400)
            self._send(status, body, "application/json; charset=utf-8")
            return
        if parsed.path == "/api/predios":
            try:
                status, body = _json_bytes({"predios": list_predios()})
            except Exception as exc:
                status, body = _json_bytes({"error": str(exc)}, 500)
            self._send(status, body, "application/json; charset=utf-8")
            return
        if parsed.path == "/api/status":
            with JOBS_LOCK:
                job = JOBS.get(CURRENT_JOB_ID) if CURRENT_JOB_ID else None
            status, body = _json_bytes(job or {"status": "idle", "log": []})
            self._send(status, body, "application/json; charset=utf-8")
            return
        if parsed.path.startswith("/api/jobs/") and not self._upload_ok():
            self._send(*_json_bytes({"error": "Escribe la clave para subir vuelos."}, 401), "application/json; charset=utf-8")
            return
        if parsed.path.startswith("/api/jobs/"):
            job_id = parsed.path.rsplit("/", 1)[-1]
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job:
                status, body = _json_bytes({"error": "Trabajo no encontrado."}, 404)
            else:
                status, body = _json_bytes(job)
            self._send(status, body, "application/json; charset=utf-8")
            return
        super().do_GET()

    def _upload_ok(self) -> bool:
        token = self.headers.get("X-Fic-Upload") or ""
        with UPLOAD_LOCK:
            return bool(token) and token in UPLOAD_TOKENS

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/api/unlock":
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
            except Exception:
                payload = {}
            given = str(payload.get("clave") or "")
            if len(given) != len(UPLOAD_PASSWORD) or not hmac.compare_digest(given, UPLOAD_PASSWORD):
                self._send(*_json_bytes({"error": "La clave no es correcta."}, 403), "application/json; charset=utf-8")
                return
            token = secrets.token_hex(16)
            with UPLOAD_LOCK:
                UPLOAD_TOKENS.add(token)
            self._send(*_json_bytes({"token": token}), "application/json; charset=utf-8")
            return
        if parsed.path in {"/api/publish", "/api/predios"} and not self._upload_ok():
            self._send(*_json_bytes({"error": "Escribe la clave para subir vuelos."}, 401), "application/json; charset=utf-8")
            return
        if parsed.path == "/api/predios":
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
                created = add_predio(payload if isinstance(payload, dict) else {})
                FLIGHTS_CACHE["at"] = 0.0
                status, body = _json_bytes({"ok": True, "predio": created, "predios": list_predios()})
            except Exception as exc:
                status, body = _json_bytes({"error": str(exc)}, 400)
            self._send(status, body, "application/json; charset=utf-8")
            return
        if parsed.path != "/api/publish":
            self._send(404, b'{"error":"Ruta no encontrada."}', "application/json; charset=utf-8")
            return
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
            flight_ids = payload.get("folders") or payload.get("flights") or []
            if not isinstance(flight_ids, list) or not flight_ids:
                raise ValueError("Selecciona al menos una carpeta de vuelo.")
        except Exception as exc:
            status, body = _json_bytes({"error": str(exc)}, 400)
            self._send(status, body, "application/json; charset=utf-8")
            return

        global CURRENT_JOB_ID
        with JOBS_LOCK:
            current = JOBS.get(CURRENT_JOB_ID) if CURRENT_JOB_ID else None
            if current and current.get("status") in {"queued", "running"}:
                status, body = _json_bytes(current)
                self._send(status, body, "application/json; charset=utf-8")
                return
        job_id = uuid.uuid4().hex[:12]
        job = {"id": job_id, "status": "queued", "step": "En espera", "log": [], "error": None, "result": None}
        with JOBS_LOCK:
            JOBS[job_id] = job
            CURRENT_JOB_ID = job_id

        def log(message: str) -> None:
            with JOBS_LOCK:
                job["log"].append(message)

        def step(text: str) -> None:
            with JOBS_LOCK:
                job["step"] = text

        def worker() -> None:
            with RUN_LOCK:
                with JOBS_LOCK:
                    job["status"] = "running"
                try:
                    result = publish_flights([str(x) for x in flight_ids], log, step)
                    with JOBS_LOCK:
                        job["status"] = "done"
                        job["result"] = result
                except Exception as exc:
                    with JOBS_LOCK:
                        job["status"] = "error"
                        job["error"] = str(exc)
                        job["log"].append(str(exc))
                    traceback.print_exc()
                finally:
                    FLIGHTS_CACHE["at"] = 0.0

        threading.Thread(target=worker, daemon=True).start()
        status, body = _json_bytes({"id": job_id, "status": "queued"})
        self._send(status, body, "application/json; charset=utf-8")


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"FruitSAP local en http://{HOST}:{PORT}/pagina_web/index.html")
    print(f"Procesar vuelos en http://{HOST}:{PORT}/pagina_web/procesar.html")
    server.serve_forever()


if __name__ == "__main__":
    main()
