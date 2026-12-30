#!/usr/bin/env python3
"""Alta de predios desde la interfaz de vuelos y huellas RGB para el mapa."""
from __future__ import annotations

import csv
import json
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np
import rasterio
import yaml
from rasterio.features import shapes
from rasterio.warp import transform_geom
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = REPO_ROOT / "scripts"
SCRIPTS_STATIC = SCRIPTS / "static_site"
for path in (str(REPO_ROOT), str(SCRIPTS), str(SCRIPTS_STATIC)):
    if path not in sys.path:
        sys.path.insert(0, path)

from pipeline_utils import bootstrap_proj_environment, load_config, predios_config  # noqa: E402
from scripts.data_prep.cuartel_areas import superficie_from_geometry  # noqa: E402
from scripts.data_prep.vectors_paths import CUARTELES_GEOJSON  # noqa: E402

bootstrap_proj_environment()

CONFIG_PATH = REPO_ROOT / "config.yaml"
DRONE_DIR = REPO_ROOT / "datos" / "drone"
DB_CSV = REPO_ROOT / "datos" / "fic_database.csv"
CREDS_CSV = REPO_ROOT / "datos" / "credenciales_propietarios.csv"
AOI_PATH = REPO_ROOT / "pagina_web" / "data_static" / "predios_aoi.geojson"
PLACE_CODE_RE = re.compile(r"^[A-Z0-9]{2,12}$")
PROP_COLS = [
    "id_cuartel", "nom_cuartel", "cultivo", "nom_predio", "propietario", "superficie",
    "asesor", "area_indap", "comuna", "provincia", "poligono_cuartel", "poligono_vuelo",
]


def _slug(text: str) -> str:
    raw = unicodedata.normalize("NFKD", str(text or ""))
    ascii_text = "".join(ch for ch in raw if not unicodedata.combining(ch))
    slug = re.sub(r"[^a-z0-9]+", "_", ascii_text.lower()).strip("_")
    return slug or "predio"


def _norm_code(value: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(value or "").upper())


def load_raw_config() -> dict:
    return yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8")) or {}


def save_raw_config(config: dict) -> None:
    CONFIG_PATH.write_text(
        yaml.safe_dump(config, allow_unicode=True, sort_keys=False),
        encoding="utf-8",
    )


def list_predios() -> list[dict]:
    predios = predios_config(load_raw_config())
    rows = []
    for pid, cfg in predios.items():
        rows.append(
            {
                "predio_id": pid,
                "name": cfg.get("name") or pid,
                "place_code": str(cfg.get("place_code") or "").upper(),
                "drone_code": str(cfg.get("drone_code") or "").upper(),
                "comuna": cfg.get("comuna") or "",
                "cultivo": cfg.get("cultivo") or "",
                "propietario": cfg.get("propietario") or "",
            }
        )
    rows.sort(key=lambda item: str(item["name"]).lower())
    return rows


def _next_cuartel_id(features: list[dict]) -> str:
    nums = []
    for feat in features:
        cid = str((feat.get("properties") or {}).get("id_cuartel") or "")
        match = re.search(r"(\d+)$", cid)
        if match:
            nums.append(int(match.group(1)))
    nxt = (max(nums) if nums else 0) + 1
    return f"c{nxt:05d}"


def _read_cuarteles() -> dict:
    if CUARTELES_GEOJSON.is_file():
        return json.loads(CUARTELES_GEOJSON.read_text(encoding="utf-8"))
    return {"type": "FeatureCollection", "features": []}


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def rgb_path_for(drone_code: str) -> Path | None:
    hits = sorted(DRONE_DIR.glob(f"{drone_code}_*_rgb.tif"))
    return hits[-1] if hits else None


def footprint_wgs84(tiff: Path):
    with rasterio.open(tiff) as ds:
        scale = max(1, int(max(ds.width, ds.height) / 1200))
        out_h = max(1, ds.height // scale)
        out_w = max(1, ds.width // scale)
        data = ds.read(
            out_shape=(ds.count, out_h, out_w),
            resampling=rasterio.enums.Resampling.nearest,
        )
        transform = ds.transform * ds.transform.scale(ds.width / out_w, ds.height / out_h)
        if ds.count >= 3:
            mask = (data[0] > 0) | (data[1] > 0) | (data[2] > 0)
        else:
            nodata = ds.nodata
            band = data[0]
            mask = np.isfinite(band)
            if nodata is not None:
                mask &= band != nodata
        geoms = [shape(geom) for geom, val in shapes(mask.astype(np.uint8), mask=mask, transform=transform) if val]
        if not geoms:
            raise RuntimeError(f"Sin píxeles válidos en {tiff.name}")
        union = unary_union(geoms).buffer(0)
        if union.is_empty:
            raise RuntimeError(f"Huella vacía en {tiff.name}")
        simplified = union.simplify(max(ds.res) * 4, preserve_topology=True)
        geom_wgs = transform_geom(ds.crs, "EPSG:4326", mapping(simplified), precision=7)
        return shape(geom_wgs)


def _upsert_csv_row(row: dict) -> None:
    rows: list[dict] = []
    if DB_CSV.is_file():
        with DB_CSV.open(encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.DictReader(handle))
    replaced = False
    for idx, current in enumerate(rows):
        if str(current.get("id_cuartel") or "") == row["id_cuartel"]:
            rows[idx] = {col: row.get(col, current.get(col, "")) for col in PROP_COLS}
            replaced = True
            break
    if not replaced:
        rows.append({col: row.get(col, "") for col in PROP_COLS})
    DB_CSV.parent.mkdir(parents=True, exist_ok=True)
    with DB_CSV.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=PROP_COLS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def _ensure_credentials(propietario: str) -> None:
    propietario = propietario.strip()
    if not propietario:
        return
    rows: list[dict] = []
    if CREDS_CSV.is_file():
        with CREDS_CSV.open(encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.DictReader(handle))
    names = {str(row.get("usuario") or "").strip().lower() for row in rows}
    if propietario.lower() not in names:
        password = propietario.split()[-1]
        rows.append({"propietario": propietario, "usuario": propietario, "contrasena": password})
        with CREDS_CSV.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=["propietario", "usuario", "contrasena"], lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)


def ensure_predio_footprint(predio_id: str) -> bool:
    """Crea o actualiza el cuartel del predio desde la ortofoto RGB, si existe."""
    config = load_config(CONFIG_PATH)
    cfg = predios_config(config).get(predio_id)
    if not cfg:
        raise RuntimeError(f"El predio {predio_id} no está en config.yaml.")
    drone_code = str(cfg.get("drone_code") or "").upper()
    tiff = rgb_path_for(drone_code)
    if tiff is None:
        return False
    geom = footprint_wgs84(tiff)
    fc = _read_cuarteles()
    features = list(fc.get("features") or [])
    existing = None
    for feat in features:
        props = feat.get("properties") or {}
        if str(props.get("predio_id") or "") == predio_id or str(props.get("poligono_vuelo") or "") == str(cfg.get("aoi_filter_val") or ""):
            existing = feat
            break
    cid = str((existing or {}).get("properties", {}).get("id_cuartel") or "") or _next_cuartel_id(features)
    display = str(cfg.get("name") or predio_id).split(" — ")[0]
    props = {
        "id_cuartel": cid,
        "nom_cuartel": "1",
        "cultivo": cfg.get("cultivo") or "Frutal",
        "nom_predio": display,
        "propietario": cfg.get("propietario") or display,
        "superficie": superficie_from_geometry(geom),
        "asesor": "Equipo FruitSAP",
        "area_indap": "",
        "comuna": cfg.get("comuna") or "",
        "provincia": cfg.get("provincia") or cfg.get("comuna") or "",
        "poligono_cuartel": cid,
        "poligono_vuelo": cfg.get("aoi_filter_val") or f"FRUITSAP-{cfg.get('place_code') or predio_id}-X",
        "fuente": tiff.name,
        "predio_id": predio_id,
    }
    feature = {"type": "Feature", "properties": props, "geometry": mapping(geom)}
    if existing is None:
        features.append(feature)
    else:
        features = [feature if feat is existing else feat for feat in features]
    fc["features"] = features
    _write_json(CUARTELES_GEOJSON, fc)

    aoi = {"type": "FeatureCollection", "features": []}
    if AOI_PATH.is_file():
        aoi = json.loads(AOI_PATH.read_text(encoding="utf-8"))
    aoi_feats = [f for f in (aoi.get("features") or []) if str((f.get("properties") or {}).get("predio_id") or "") != predio_id]
    aoi_feats.append(
        {
            "type": "Feature",
            "properties": {"predio_id": predio_id, "nombre": cfg.get("name")},
            "geometry": mapping(geom),
        }
    )
    aoi["features"] = aoi_feats
    _write_json(AOI_PATH, aoi)
    _upsert_csv_row(props)
    _ensure_credentials(str(props["propietario"]))
    return True


def sync_static_vectors() -> None:
    from scripts.data_prep.sync_predios_master import main as sync_main

    sync_main()


def ensure_all_footprints() -> None:
    config = load_config(CONFIG_PATH)
    for predio_id in predios_config(config):
        ensure_predio_footprint(predio_id)
    sync_static_vectors()


def add_predio(payload: dict) -> dict:
    name = str(payload.get("name") or payload.get("nombre") or "").strip()
    place_code = _norm_code(payload.get("place_code") or payload.get("codigo") or "")
    comuna = str(payload.get("comuna") or "").strip()
    cultivo = str(payload.get("cultivo") or "Frutal").strip() or "Frutal"
    propietario = str(payload.get("propietario") or name).strip() or name
    if not name:
        raise ValueError("Escribe el nombre del predio.")
    if not PLACE_CODE_RE.match(place_code):
        raise ValueError("El código debe tener 2 a 12 letras o números, igual que en la carpeta del vuelo.")

    config = load_raw_config()
    predios = config.setdefault("predios", {})
    for pid, cfg in predios.items():
        existing_place = _norm_code(cfg.get("place_code") or "")
        drone_code = _norm_code(cfg.get("drone_code") or "")
        if place_code in {existing_place, drone_code, _norm_code(pid)} or drone_code.endswith(place_code):
            raise ValueError(f"El código {place_code} ya está asignado a {cfg.get('name') or pid}.")

    predio_id = _slug(name)
    base = predio_id
    n = 2
    while predio_id in predios:
        predio_id = f"{base}_{n}"
        n += 1

    drone_code = f"M3M_{place_code}"
    display = f"{name} — {comuna}" if comuna else name
    predios[predio_id] = {
        "name": display,
        "aoi_filter_col": "poligono_vuelo",
        "aoi_filter_val": f"FRUITSAP-{place_code}-X",
        "drone_code": drone_code,
        "s2_code": drone_code,
        "place_code": place_code,
        "comuna": comuna,
        "cultivo": cultivo,
        "propietario": propietario,
    }
    save_raw_config(config)
    has_geom = ensure_predio_footprint(predio_id)
    if has_geom:
        sync_static_vectors()
    return {
        "predio_id": predio_id,
        "name": display,
        "place_code": place_code,
        "drone_code": drone_code,
        "has_geometry": has_geom,
    }


if __name__ == "__main__":
    ensure_all_footprints()
    print("Predios sincronizados.")
