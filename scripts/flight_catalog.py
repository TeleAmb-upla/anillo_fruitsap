#!/usr/bin/env python3
"""Catálogo de vuelos originales M3M, M3T y ZL2 para la página local."""

from __future__ import annotations

import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = REPO_ROOT / "config.yaml"
FLIGHT_ROOTS = [
    Path(r"\\172.16.84.177\Public\Vuelos_Drones"),
    Path(r"\\NASLaboratorio\Public\Vuelos_Drones"),
]
FLIGHT_NAME = re.compile(
    r"^(M3M|M3T|ZL2)_([A-Z0-9]+)_(\d{4})_(\d{2})_(\d{2})$",
    re.I,
)
FIC_NAME = re.compile(r"FIC-([A-Z0-9-]+)", re.I)
SENSOR_LABEL = {
    "M3M": "Multiespectral",
    "M3T": "Térmico",
    "ZL2": "LiDAR",
}
# Vuelos que no se publican, con el motivo que ve el usuario.
BLOCKED_FLIGHTS = {}
SCAN_WORKERS = 16
M3M_PRODUCTS = ("ndvi", "ndwi", "rgb")
M3T_PRODUCTS = ("thermal", "rgb")
FIC_ALIASES = {
    "GRE": "M3M_GRE",
    "PAL": "M3M_PAL",
    "SAD": "M3M_SAD",
    "LAGREDA": "M3M_GRE",
    "LASPALMAS": "M3M_PAL",
    "SANTAADELA": "M3M_SAD",
}
PLACE_CODE_TO_DRONE = {
    "GRE": "M3M_GRE",
    "PAL": "M3M_PAL",
    "SAD": "M3M_SAD",
}
NAME_HINTS = (
    ("LAGREDA", "M3M_GRE"),
    ("LASPALMAS", "M3M_PAL"),
    ("SANTAADELA", "M3M_SAD"),
)


def load_predios() -> dict[str, dict]:
    raw = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8")) or {}
    return raw.get("predios") or {}


def flight_root() -> Path:
    for root in FLIGHT_ROOTS:
        if root.is_dir():
            return root
    raise FileNotFoundError("No se encontró la carpeta de vuelos originales en el NAS.")


def _is_flight_dir(path: Path) -> bool:
    return path.is_dir() and bool(FLIGHT_NAME.match(path.name))


def _subdirs(folder: Path) -> list[Path]:
    """Subcarpetas con ``scandir``: evita una consulta de red por archivo."""
    try:
        with os.scandir(folder) as it:
            return [Path(e.path) for e in it if e.is_dir()]
    except OSError:
        return []


def iter_flight_dirs(root: Path) -> list[Path]:
    """Busca carpetas de vuelo hasta tres niveles bajo ``root``."""
    found: list[Path] = []
    level = [root]
    with ThreadPoolExecutor(SCAN_WORKERS) as pool:
        for _ in range(3):
            pending: list[Path] = []
            for children in pool.map(_subdirs, level):
                for child in children:
                    (found if FLIGHT_NAME.match(child.name) else pending).append(child)
            level = pending
    return sorted(found, key=lambda p: str(p).lower())


def photo_folders(flight_dir: Path) -> list[str]:
    return sorted(p.name for p in _subdirs(flight_dir) if p.name.upper().startswith("DJI_"))


def _normalize_fic_token(token: str) -> str:
    text = token.upper().strip("-")
    for suffix in ("-M", "-T", "-L", "-X"):
        if text.endswith(suffix):
            text = text[: -len(suffix)]
    return text.replace("-", "_")


def _predio_payload(predios: dict[str, dict], pid: str) -> dict:
    return {
        "predio_id": pid,
        "drone_code": predios[pid].get("drone_code"),
        "name": predios[pid].get("name"),
    }


def _lookup_drone_code(token: str, predios: dict[str, dict]) -> dict | None:
    codes = {str(cfg.get("drone_code") or "").upper(): pid for pid, cfg in predios.items()}
    places = {str(cfg.get("place_code") or "").upper(): pid for pid, cfg in predios.items() if cfg.get("place_code")}
    ids = {pid.upper(): pid for pid in predios}
    key = FIC_ALIASES.get(token, token)
    if key in codes:
        return _predio_payload(predios, codes[key])
    if key in places:
        return _predio_payload(predios, places[key])
    if key in ids:
        return _predio_payload(predios, ids[key])
    m3m_key = f"M3M_{key}"
    if m3m_key in codes:
        return _predio_payload(predios, codes[m3m_key])
    return None


def predio_from_flight(
    flight_dir: Path, predios: dict[str, dict], photos: list[str] | None = None
) -> dict | None:
    if photos is None:
        photos = photo_folders(flight_dir)
    tokens: list[str] = []
    blob = " ".join(photos).upper().replace("-", "").replace("_", "").replace(" ", "")
    for name in photos:
        match = FIC_NAME.search(name)
        if match:
            tokens.append(_normalize_fic_token(match.group(1)))
    for token in tokens:
        found = _lookup_drone_code(token, predios)
        if found:
            return found
    if "SALAZAR" in blob:
        found = _lookup_drone_code("R_SALAZAR", predios)
        if found:
            return found
    for hint, drone_code in NAME_HINTS:
        if hint in blob:
            found = _lookup_drone_code(drone_code, predios)
            if found:
                return found
    for pid, cfg in predios.items():
        hint = "".join(ch for ch in str(cfg.get("name") or "").upper() if ch.isalnum())
        if hint and hint in blob:
            return _predio_payload(predios, pid)
        propietario = "".join(ch for ch in str(cfg.get("propietario") or "").upper() if ch.isalnum())
        if propietario and propietario in blob:
            return _predio_payload(predios, pid)
    match = FLIGHT_NAME.match(flight_dir.name)
    if match:
        place = match.group(2).upper()
        found = _lookup_drone_code(place, predios)
        if found:
            return found
        drone_code = PLACE_CODE_TO_DRONE.get(place)
        if drone_code:
            found = _lookup_drone_code(drone_code, predios)
            if found:
                return found
    return None


def _first_match(folder: Path, suffix: str) -> Path | None:
    if not folder.is_dir():
        return None
    hits = sorted(folder.glob(f"*_{suffix}.tif")) + sorted(folder.glob(f"*_{suffix}.tiff"))
    return hits[0] if hits else None


def _has_las(folder: Path, depth: int = 4) -> bool:
    """¿Hay una nube LAS exportada? No entra a las carpetas de fotos ni temporales."""
    nested: list[Path] = []
    try:
        with os.scandir(folder) as it:
            for entry in it:
                name = entry.name.lower()
                if entry.is_dir():
                    if depth > 0 and name != ".temp" and not name.startswith("dji_"):
                        nested.append(Path(entry.path))
                elif name.endswith(".las"):
                    return True
    except OSError:
        return False
    nested.sort(key=lambda p: p.name.lower() not in {"lidars", "terra_las"})
    return any(_has_las(child, depth - 1) for child in nested)


def _quick_products(flight_dir: Path, sensor: str) -> list[str]:
    """Productos disponibles, solo con nombres de archivo (para el listado)."""
    if sensor == "ZL2":
        return ["las"] if _has_las(flight_dir) else []
    kinds = M3M_PRODUCTS if sensor == "M3M" else M3T_PRODUCTS
    try:
        names = [n.lower() for n in os.listdir(flight_dir / "resultados")]
    except OSError:
        return []
    return [k for k in kinds if any(n.endswith((f"_{k}.tif", f"_{k}.tiff")) for n in names)]


def products_for(flight_dir: Path, sensor: str) -> dict[str, str]:
    found: dict[str, str] = {}
    results = flight_dir / "resultados"
    if sensor == "M3M":
        for key in M3M_PRODUCTS:
            path = _first_match(results, key)
            if path:
                found[key] = str(path)
    elif sensor == "M3T":
        for key in M3T_PRODUCTS:
            path = _first_match(results, key)
            if path:
                found[key] = str(path)
    elif sensor == "ZL2":
        las_files = _lidar_clouds(flight_dir)
        if las_files:
            found["las"] = str(max(las_files, key=lambda p: p.stat().st_size))
    return found


def _lidar_clouds(flight_dir: Path) -> list[Path]:
    preferred: list[Path] = []
    fallback: list[Path] = []
    for path in flight_dir.rglob("*.las"):
        parts = {part.lower() for part in path.parts}
        if ".temp" in parts:
            continue
        if any(part.lower().startswith("terra_las") for part in path.parts):
            preferred.append(path)
        else:
            fallback.append(path)
    return preferred or fallback


def published_keys() -> set[str]:
    meta_path = REPO_ROOT / "pagina_web" / "data_static" / "drone" / "metadata.json"
    if not meta_path.is_file():
        return set()
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    keys = set()
    rasters = meta.get("rasters") or {}
    if isinstance(rasters, dict):
        for item in rasters.values():
            if isinstance(item, dict):
                keys.add(f"{item.get('predio_id')}|{item.get('period_key')}|{item.get('index')}")
    clouds = meta.get("pointclouds") or {}
    if isinstance(clouds, dict):
        for item in clouds.values():
            if isinstance(item, dict):
                keys.add(f"{item.get('predio_id')}|{item.get('period_key')}|lidar")
    return keys


def describe_flight(
    flight_dir: Path, predios: dict[str, dict], published: set[str], quick: bool = False
) -> dict:
    match = FLIGHT_NAME.match(flight_dir.name)
    assert match
    sensor = match.group(1).upper()
    date = f"{match.group(3)}{match.group(4)}{match.group(5)}"
    photos = photo_folders(flight_dir)
    predio = predio_from_flight(flight_dir, predios, photos)
    if quick and not predio:
        products = []
    elif quick:
        products = _quick_products(flight_dir, sensor)
    else:
        products = products_for(flight_dir, sensor)
    on_web = False
    blocked = BLOCKED_FLIGHTS.get(flight_dir.name.upper())
    if predio and products:
        if sensor == "ZL2":
            on_web = f"{predio['predio_id']}|{date}|lidar" in published
        else:
            on_web = all(
                f"{predio['predio_id']}|{date}|{kind}" in published
                for kind in products
                if kind != "las"
            )
    status = "listo"
    if not predio:
        status = "sin_predio"
    elif blocked:
        status = "bloqueado"
    elif not products and sensor == "ZL2":
        status = "falta_lidar"
    elif not products:
        status = "falta_procesar" if photos else "sin_fotos"
    elif on_web:
        status = "en_web"
    return {
        "id": flight_dir.name,
        "path": str(flight_dir),
        "sensor": sensor,
        "sensor_label": SENSOR_LABEL[sensor],
        "place_code": match.group(2).upper(),
        "date": date,
        "region": flight_dir.parent.parent.name if flight_dir.parent.parent.name.startswith("REGION_") else flight_dir.parent.name,
        "comuna": flight_dir.parent.name,
        "predio_id": None if not predio else predio["predio_id"],
        "predio_name": None if not predio else predio["name"],
        "drone_code": None if not predio else predio["drone_code"],
        "products": sorted(products),
        "photo_folders": photos,
        "on_web": on_web,
        "missing": []
        if not predio
        else sorted(
            kind
            for kind in products
            if f"{predio['predio_id']}|{date}|{'lidar' if kind == 'las' else kind}" not in published
        ),
        "status": status,
        "reason": blocked,
    }


def list_flights() -> dict:
    root = flight_root()
    predios = load_predios()
    published = published_keys()
    with ThreadPoolExecutor(SCAN_WORKERS) as pool:
        flights = list(
            pool.map(
                lambda path: describe_flight(path, predios, published, quick=True),
                iter_flight_dirs(root),
            )
        )
    flights.sort(key=lambda item: (item["date"], item["id"]), reverse=True)
    return {"root": str(root), "count": len(flights), "flights": flights}


def browse_roots() -> list[dict]:
    roots: list[dict] = []
    seen: set[str] = set()
    try:
        nas = flight_root()
        roots.append({"name": "Vuelos_Drones", "path": str(nas)})
        seen.add(str(nas).lower())
    except FileNotFoundError:
        pass
    for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ":
        drive = Path(f"{letter}:/")
        if drive.exists():
            key = str(drive).lower()
            if key not in seen:
                roots.append({"name": f"Disco {letter}:", "path": str(drive)})
                seen.add(key)
    home = Path.home()
    if home.is_dir() and str(home).lower() not in seen:
        roots.append({"name": "Usuario", "path": str(home)})
    return roots


def browse_folder(raw_path: str | None = None) -> dict:
    if not raw_path:
        return {
            "path": "",
            "parent": None,
            "roots": browse_roots(),
            "entries": [],
            "flight": None,
        }
    path = Path(raw_path)
    if not path.is_dir():
        raise FileNotFoundError(f"No existe la carpeta: {raw_path}")
    entries = []
    try:
        children = sorted(path.iterdir(), key=lambda p: p.name.lower())
    except OSError as exc:
        raise FileNotFoundError(f"No se pudo abrir {path}: {exc}") from exc
    for child in children:
        if not child.is_dir() or child.name.startswith("."):
            continue
        entries.append(
            {
                "name": child.name,
                "path": str(child),
                "is_flight": bool(FLIGHT_NAME.match(child.name)),
            }
        )
    flight = None
    if FLIGHT_NAME.match(path.name):
        flight = describe_flight(path, load_predios(), published_keys())
    parent = path.parent
    parent_path = None if parent == path else str(parent)
    return {
        "path": str(path),
        "parent": parent_path,
        "roots": browse_roots(),
        "entries": entries,
        "flight": flight,
    }


def describe_flight_path(raw_path: str) -> dict:
    path = Path(raw_path)
    if not path.is_dir() or not FLIGHT_NAME.match(path.name):
        raise FileNotFoundError(f"La carpeta no es un vuelo M3M, M3T o ZL2: {raw_path}")
    return describe_flight(path, load_predios(), published_keys())


if __name__ == "__main__":
    print(json.dumps(list_flights(), ensure_ascii=False, indent=2))
