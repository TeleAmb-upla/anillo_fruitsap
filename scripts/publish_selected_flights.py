#!/usr/bin/env python3
"""Publica vuelos originales seleccionados en la web local de FruitSAP."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = REPO_ROOT / "scripts"
DRON_ROOT = REPO_ROOT.parent / "dron_processing"
DATA_DRONE = REPO_ROOT / "datos" / "drone"

if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from flight_catalog import (  # noqa: E402
    BLOCKED_FLIGHTS,
    FLIGHT_NAME,
    describe_flight,
    load_predios,
    photo_folders,
    products_for,
    published_keys,
)


def _log(log, message: str) -> None:
    log(message)
    print(message, flush=True)


def _place_file(src: Path, dst: Path, log) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.is_file() and dst.stat().st_size == src.stat().st_size:
        _log(log, f"Ya estaba {dst.name}")
        return
    try:
        if dst.exists():
            dst.unlink()
        os.link(src, dst)
        _log(log, f"Enlazado {dst.name}")
    except OSError:
        shutil.copy2(src, dst)
        _log(log, f"Copiado {dst.name}")


def _python_for_processing() -> Path:
    candidates = [
        DRON_ROOT / ".venv" / "Scripts" / "python.exe",
        Path(r"C:\Users\Javier\.venvs\dron_processing\Scripts\python.exe"),
        Path(sys.executable),
    ]
    for path in candidates:
        if path.is_file():
            return path
    return Path(sys.executable)


def _run(cmd: list[str], cwd: Path, log, ok_token: str | None = None) -> None:
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(
        cmd,
        cwd=str(cwd),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    assert proc.stdout is not None
    lines: list[str] = []
    for line in proc.stdout:
        text = line.rstrip()
        if text:
            lines.append(text)
            _log(log, text)
    code = proc.wait()
    joined = "\n".join(lines)
    if code != 0 or (ok_token and ok_token not in joined):
        raise RuntimeError(lines[-1] if lines else "El proceso se detuvo sin detalle.")


def process_missing_products(flight_dir: Path, sensor: str, log) -> None:
    photos = photo_folders(flight_dir)
    if not photos:
        raise RuntimeError(f"{flight_dir.name}: no hay carpetas de fotos para procesar.")
    if not DRON_ROOT.is_dir():
        raise RuntimeError("No está el proyecto dron_processing para generar los productos.")
    py = _python_for_processing()
    indices = ["NDVI", "NDWI", "NDCI"]
    code = f"""
import sys
from pathlib import Path
sys.path.insert(0, r"{DRON_ROOT}")
from app.pipeline import run_job_pipeline
from app.progress import ProgressReporter
flight = Path(r"{flight_dir}")
photos = {photos!r}
reporter = ProgressReporter(flight)
run_job_pipeline(
    {sensor!r},
    flight,
    flight,
    flight / "processing.log",
    reporter,
    indices={indices!r},
    folder_name=photos[0],
    extra_folder_names=photos[1:],
)
print("PROCESS_OK")
"""
    _log(log, f"Procesando fotos de {flight_dir.name} con el flujo {sensor}.")
    _run([str(py), "-c", code], DRON_ROOT, log, ok_token="PROCESS_OK")


def ingest_flight(flight: dict, log) -> list[Path]:
    flight_dir = Path(flight["path"])
    sensor = flight["sensor"]
    drone_code = str(flight["drone_code"])
    date = flight["date"]
    ymd = f"{date[:4]}_{date[4:6]}_{date[6:8]}"
    products = products_for(flight_dir, sensor)
    if not products:
        if sensor == "ZL2":
            raise RuntimeError(
                f"{flight_dir.name}: no hay nube LAS en lidars/terra_las. El LiDAR se exporta desde DJI Terra."
            )
        process_missing_products(flight_dir, sensor, log)
        products = products_for(flight_dir, sensor)
        if not products:
            raise RuntimeError(f"{flight_dir.name}: el procesamiento no dejó productos en resultados.")
    copied: list[Path] = []
    for kind, src in products.items():
        src_path = Path(src)
        if kind == "las":
            dst = DATA_DRONE / f"{drone_code}_{ymd}_las.las"
        else:
            dst = DATA_DRONE / f"{drone_code}_{ymd}_{kind}.tif"
        _place_file(src_path, dst, log)
        copied.append(dst)
    return copied


def _augment_running() -> bool:
    needle = "augment_cuartel_timeseries.py"
    try:
        import psutil  # type: ignore
    except Exception:
        psutil = None
    if psutil is not None:
        for proc in psutil.process_iter(["name", "cmdline"]):
            name = str(proc.info.get("name") or "").lower()
            if name not in {"python.exe", "pythonw.exe", "python"}:
                continue
            cmd = " ".join(proc.info.get("cmdline") or [])
            if needle in cmd:
                return True
        return False
    if sys.platform == "win32":
        proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "Get-CimInstance Win32_Process -Filter \"Name='python.exe' OR Name='pythonw.exe'\" | "
                "Where-Object { $_.CommandLine -and $_.CommandLine.Contains('augment_cuartel_timeseries.py') } | "
                "Select-Object -ExpandProperty ProcessId",
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        return bool((proc.stdout or "").strip())
    return False


def _wait_for_augment(log) -> None:
    warned = False
    while _augment_running():
        if not warned:
            _log(log, "Esperando a que termine la actualización de series anterior.")
            warned = True
        time.sleep(2)


def run_web_export(copied: list[Path], log, step=lambda text: None) -> None:
    py = sys.executable
    tiffs = [p for p in copied if p.suffix.lower() in {".tif", ".tiff"}]
    las_files = [p for p in copied if p.suffix.lower() == ".las"]
    if tiffs:
        _wait_for_augment(log)
        _log(log, "Exportando ortofotos e índices a la web.")
        exporter = SCRIPTS / "static_site" / "export_single_drone_raster.py"
        for num, tiff in enumerate(tiffs, 1):
            step(f"Preparando imágenes para el mapa ({num} de {len(tiffs)})")
            _log(log, f"Publicando {tiff.name}")
            _run([py, "-u", str(exporter), str(tiff)], REPO_ROOT, log)
    if las_files:
        if not tiffs:
            meta = REPO_ROOT / "pagina_web" / "data_static" / "drone" / "metadata.json"
            if not meta.is_file():
                _log(log, "Creando metadatos del dron antes de publicar LiDAR.")
                _run([py, str(SCRIPTS / "static_site" / "export_data_ortho.py"), "drone"], REPO_ROOT, log)
        step("Preparando la vista 3D")
        _log(log, "Publicando nubes LiDAR.")
        _run([py, str(SCRIPTS / "lidar" / "build_pointclouds.py")], REPO_ROOT, log)
    if tiffs:
        step("Actualizando los gráficos por cuartel")
        _log(log, "Actualizando series por cuartel.")
        _run(
            [py, str(SCRIPTS / "static_site" / "augment_cuartel_timeseries.py"), "--source", "drone"],
            REPO_ROOT,
            log,
        )


def _resolve_flight_path(raw: str) -> Path:
    text = raw.strip()
    path = Path(text)
    if path.is_dir():
        return path
    from flight_catalog import flight_root, iter_flight_dirs

    found = {item.name: item for item in iter_flight_dirs(flight_root())}
    if text in found:
        return found[text]
    raise RuntimeError(f"No se encontró la carpeta del vuelo: {text}")


def publish_flights(flight_ids: list[str], log, step=lambda text: None) -> dict:
    predios = load_predios()
    published = published_keys()
    wanted = [item.strip() for item in flight_ids if item and item.strip()]
    if not wanted:
        raise RuntimeError("No hay vuelos seleccionados.")

    copied: list[Path] = []
    done = []
    failed = []
    for num, raw in enumerate(wanted, 1):
        name = Path(raw).name
        step(f"Revisando vuelo {num} de {len(wanted)}")
        try:
            path = _resolve_flight_path(raw)
            name = path.name
            if not FLIGHT_NAME.match(name):
                raise RuntimeError("El nombre de la carpeta no corresponde a un vuelo.")
            if name.upper() in BLOCKED_FLIGHTS:
                raise RuntimeError(BLOCKED_FLIGHTS[name.upper()])
            info = describe_flight(path, predios, published)
            _log(log, f"{info['id']} · {info['sensor_label']} · {info['status']}")
            _log(log, info["path"])
            if not info["drone_code"]:
                raise RuntimeError("No sabemos a qué predio pertenece (no está en config.yaml).")
            if info["status"] == "falta_procesar":
                step(f"Procesando fotos del vuelo {num} de {len(wanted)}")
            else:
                step(f"Copiando vuelo {num} de {len(wanted)}")
            copied.extend(ingest_flight(info, log))
            try:
                from scripts.data_prep.predio_registry import ensure_predio_footprint, sync_static_vectors

                if ensure_predio_footprint(str(info["predio_id"])):
                    sync_static_vectors()
                    _log(log, f"Contorno del predio actualizado: {info['predio_name']}")
            except Exception as exc:
                _log(log, f"No se pudo actualizar el contorno de {info['predio_id']}: {exc}")
            done.append(info["path"])
        except Exception as exc:  # un vuelo con problemas no detiene a los demás
            _log(log, f"{name}: {exc}")
            failed.append({"id": name, "error": str(exc)})
    if not done:
        detail = " ".join(f"{item['id']}: {item['error']}" for item in failed)
        raise RuntimeError(f"No se pudo subir ningún vuelo. {detail}")
    run_web_export(copied, log, step)
    _log(log, "Vuelos publicados en la web local.")
    return {"flights": done, "failed": failed, "files": [p.name for p in copied]}


if __name__ == "__main__":
    publish_selected_flights = publish_flights(sys.argv[1:], print)
    print(publish_selected_flights)
