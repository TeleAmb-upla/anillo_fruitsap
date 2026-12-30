#!/usr/bin/env python3
"""Adapta ``datos/ipa_cuarteles.geojson`` al GeoJSON maestro de cuarteles FIC."""
from __future__ import annotations

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

import geopandas as gpd
from shapely.geometry import mapping, shape

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.data_prep.cuartel_areas import superficie_from_geometry  # noqa: E402
from scripts.data_prep.vectors_paths import CUARTELES_GEOJSON  # noqa: E402

IPA_PATH = REPO_ROOT / "datos" / "ipa_cuarteles.geojson"
OLD_PATH = CUARTELES_GEOJSON
DB_CSV = REPO_ROOT / "datos" / "fic_database.csv"
CREDS_CSV = REPO_ROOT / "datos" / "credenciales_propietarios.csv"
COMUNAS_SHP = REPO_ROOT / "datos" / "vectores" / "comunas" / "comunas.shp"

PREDIO_ID_FROM_CODE = {
    "A_BRITO_RCI": "a_brito_rci",
    "A_BRITO_RPA": "a_brito_rpa",
    "B_DEVOTO": "b_devoto",
    "C_ALVARADO": "c_alvarado",
    "D_MONDACA": "d_mondaca",
    "E_SAZO": "e_sazo",
    "J_CONTRERAS": "j_contreras",
    "L_MARTINEZ": "l_martinez",
    "O_HERRERA": "o_herrera",
    "R_PANI": "r_pani",
    "R_PORFIRI": "r_porfiri",
    "R_SALAZAR": "r_salazar",
    "A_INGUERZON": "a_inguerzon",
    "V_FERNANDEZ": "v_fernandez",
    "V_SIEBENTHAL": "v_siebenthal",
    "V_SIEBENTHAL2": "v_siebenthal2",
    "V_SIEBENTHAL3": "v_siebenthal3",
    "P_CANESSA": "p_canessa",
    "P_CANESSA_1": "p_canessa_1",
    "P_CANESSA_2": "p_canessa_2",
    "C_JORQUERA": "c_jorquera",
    "N_LIVELLARA": "n_livellara",
}

POLIGONO_VUELO = {
    "L_MARTINEZ": "FIC-L-MARTINEZ-X",
    "R_PANI": "FIC-R-PANI-X",
    "D_MONDACA": "FIC-D-MONDACA-X",
    "J_CONTRERAS": "FIC-J-CONTRERAS-X",
    "E_SAZO": "FIC-E-SAZO-X",
    "O_HERRERA": "FIC-O-HERRERA-X",
    "A_BRITO_RCI": "FIC-A-BRITO-X",
    "A_BRITO_RPA": "FIC-A-BRITO-X",
    "B_DEVOTO": "FIC-B-DEVOTO-X",
    "C_ALVARADO": "FIC-C-ALVARADO-X",
    "R_PORFIRI": "FIC-B-PORFIRI-X",
    "V_SIEBENTHAL": "FIC-V-SIEBENTHAL-X",
    "V_SIEBENTHAL2": "FIC-V-SIEBENTHAL2-X",
    "V_SIEBENTHAL3": "FIC-V-SIEBENTHAL3-X",
    "A_INGUERZON": "FIC-A-INGUERZON-X",
    "V_FERNANDEZ": "FIC-V-FERNANDEZ-X",
    "R_SALAZAR": "FIC-R-SALAZAR-X",
    "P_CANESSA": "FIC-P-CANESSA-X",
    "P_CANESSA_1": "FIC-P-CANESSA-1-X",
    "P_CANESSA_2": "FIC-P-CANESSA-2-X",
    "C_JORQUERA": "FIC-C-JORQUERA-X",
    "N_LIVELLARA": "FIC-N-LIVELLARA-X",
}

OWNER_FROM_PREDIO = {
    "P_CANESSA": "Pietro Canessa",
    "P_CANESSA_1": "Pietro Canessa",
    "P_CANESSA_2": "Pietro Canessa",
    "C_JORQUERA": "Cristian Jorquera",
    "N_LIVELLARA": "Nieggiorba Livellara",
    "R_SALAZAR": "Rodrigo Salazar",
}

PROP_COLS = [
    "id_cuartel",
    "nom_cuartel",
    "cultivo",
    "nom_predio",
    "propietario",
    "superficie",
    "asesor",
    "area_indap",
    "comuna",
    "provincia",
    "poligono_cuartel",
    "poligono_vuelo",
    "fuente",
    "plot_id",
    "predio_id",
]


def _load_csv(path: Path) -> list[dict[str, str]]:
    if not path.is_file():
        return []
    with path.open(encoding="utf-8-sig", newline="") as f:
        return [{k: (v or "").strip() for k, v in row.items()} for row in csv.DictReader(f)]


def _old_by_id() -> dict[str, dict]:
    if not OLD_PATH.is_file():
        return {}
    fc = json.loads(OLD_PATH.read_text(encoding="utf-8"))
    out = {}
    for feat in fc.get("features") or []:
        props = feat.get("properties") or {}
        cid = str(props.get("id_cuartel") or "").strip().lower()
        if cid:
            out[cid] = {"properties": props, "geometry": shape(feat["geometry"])}
    return out


def _salazar_id_map(new_feats: list[dict], old_by_id: dict[str, dict]) -> dict[str, str]:
    old_sal = [
        (cid, item["geometry"])
        for cid, item in old_by_id.items()
        if str(item["properties"].get("propietario") or "") == "Rodrigo Salazar"
    ]
    mapping_ids: dict[str, str] = {}
    used: set[str] = set()
    for feat in new_feats:
        props = feat.get("properties") or {}
        if str(props.get("predio_id") or "") != "R_SALAZAR":
            continue
        geom = shape(feat["geometry"])
        best_id = ""
        best_iou = 0.0
        for cid, old_geom in old_sal:
            if cid in used:
                continue
            inter = geom.intersection(old_geom).area
            union = geom.union(old_geom).area
            iou = inter / union if union else 0.0
            if iou > best_iou:
                best_iou = iou
                best_id = cid
        if best_id and best_iou >= 0.8:
            mapping_ids[str(props.get("cuartel_id") or "").strip().upper()] = best_id
            used.add(best_id)
    return mapping_ids


def _comuna_lookup():
    comunas = gpd.read_file(COMUNAS_SHP).to_crs(4326)

    def lookup(geom) -> tuple[str, str]:
        centroid = geom.centroid
        hit = comunas[comunas.contains(centroid)]
        if hit.empty:
            hit = comunas[comunas.intersects(geom)]
        if hit.empty:
            return "", ""
        row = hit.iloc[0]
        return str(row.get("NOM_COM") or "").strip(), str(row.get("PROV") or "").strip()

    return lookup


def adapt() -> dict:
    if not IPA_PATH.is_file():
        raise SystemExit(f"No existe {IPA_PATH}")
    ipa = json.loads(IPA_PATH.read_text(encoding="utf-8"))
    old_by_id = _old_by_id()
    db_by_id = {row["id_cuartel"].lower(): row for row in _load_csv(DB_CSV) if row.get("id_cuartel")}
    cred_names = {row["propietario"] for row in _load_csv(CREDS_CSV) if row.get("propietario")}
    salazar_ids = _salazar_id_map(ipa.get("features") or [], old_by_id)
    comuna_of = _comuna_lookup()

    pending: list[dict] = []
    counters: dict[str, int] = defaultdict(int)
    for feat in ipa.get("features") or []:
        props = feat.get("properties") or {}
        predio_code = str(props.get("predio_id") or "").strip().upper()
        raw_id = str(props.get("cuartel_id") or "").strip()
        geom = shape(feat["geometry"])
        cid = salazar_ids.get(raw_id.upper()) or raw_id.lower()
        old = old_by_id.get(cid) or {}
        old_props = old.get("properties") or {}
        db_row = db_by_id.get(cid) or {}
        counters[predio_code] += 1
        propietario = (
            str(old_props.get("propietario") or db_row.get("propietario") or "").strip()
            or OWNER_FROM_PREDIO.get(predio_code, "")
        )
        if propietario and propietario not in cred_names and predio_code in OWNER_FROM_PREDIO:
            propietario = OWNER_FROM_PREDIO[predio_code]
        comuna, provincia = comuna_of(geom)
        nom_cuartel = str(old_props.get("nom_cuartel") or db_row.get("nom_cuartel") or "").strip()
        if not nom_cuartel:
            nom_cuartel = str(counters[predio_code])
        asesor = str(old_props.get("asesor") or db_row.get("asesor") or "").strip()
        if not asesor and propietario and predio_code in OWNER_FROM_PREDIO:
            asesor = propietario
        nom_predio = str(old_props.get("nom_predio") or db_row.get("nom_predio") or "").strip()
        if not nom_predio:
            nom_predio = predio_code
        pending.append(
            {
                "id_cuartel": cid,
                "nom_cuartel": nom_cuartel,
                "cultivo": str(old_props.get("cultivo") or db_row.get("cultivo") or "").strip(),
                "nom_predio": nom_predio,
                "propietario": propietario,
                "superficie": superficie_from_geometry(geom),
                "asesor": asesor,
                "area_indap": str(old_props.get("area_indap") or db_row.get("area_indap") or "").strip(),
                "comuna": comuna or str(old_props.get("comuna") or db_row.get("comuna") or "").strip(),
                "provincia": provincia or str(old_props.get("provincia") or db_row.get("provincia") or "").strip(),
                "poligono_cuartel": cid,
                "poligono_vuelo": POLIGONO_VUELO.get(predio_code, predio_code),
                "fuente": "datos/ipa_cuarteles.geojson",
                "plot_id": str(old_props.get("plot_id") or "").strip(),
                "predio_id": PREDIO_ID_FROM_CODE.get(predio_code, predio_code.lower()),
                "geometry": mapping(geom),
            }
        )

    pending.sort(key=lambda item: item["id_cuartel"])
    features = []
    for item in pending:
        props = {col: item[col] for col in PROP_COLS}
        features.append({"type": "Feature", "properties": props, "geometry": item["geometry"]})
    return {"type": "FeatureCollection", "name": "cuarteles", "features": features}


def main() -> None:
    fc = adapt()
    CUARTELES_GEOJSON.parent.mkdir(parents=True, exist_ok=True)
    CUARTELES_GEOJSON.write_text(json.dumps(fc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    owners = sorted({(f["properties"].get("propietario") or "") for f in fc["features"] if f["properties"].get("propietario")})
    print(f"cuarteles.geojson ({len(fc['features'])} cuarteles, {len(owners)} propietarios con nombre)")
    print("Salazar IDs:", sorted(f["properties"]["id_cuartel"] for f in fc["features"] if f["properties"].get("predio_id") == "r_salazar"))


if __name__ == "__main__":
    main()
