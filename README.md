# Anillo FruitSAP — Dron y satélite (explorador web)

Plataforma de visualización con la misma estructura que `fic_agro`: `config.yaml`, scripts de exportación a `pagina_web/data_static/` y frontend en `pagina_web/`.

- **Dron multiespectral**: fuente actual (`datos/drone/...`).
- **Satélite**: misma tubería que FIC Agro; queda preparada y desactivada hasta que existan series en `datos/satelite/`.

## Estructura

```text
anillo_fruitsap/
├── config.yaml
├── requirements.txt
├── index.html
├── scripts/
│   ├── static_site/
│   ├── data_prep/
│   ├── gee/
│   └── lidar/
├── datos/
│   ├── drone/
│   ├── satelite/
│   └── vectores/
├── pagina_web/
│   ├── index.html
│   ├── explorador.html
│   ├── procesar.html
│   ├── assets/
│   └── data_static/
├── analisis/
├── entregas/
├── documentación/
└── logs/
```

## Predios actuales

| Predio | Código de vuelo | Comuna |
|---|---|---|
| La Greda | `M3M_GRE` | Los Andes |
| Las Palmas | `M3M_PAL` | La Calera |
| Santa Adela | `M3M_SAD` | Los Andes |

Archivos de entrada:

```text
datos/drone/M3M_GRE_YYYY_MM_DD_{ndvi,ndwi,rgb,thermal}.tif
datos/drone/M3M_PAL_YYYY_MM_DD_{ndvi,ndwi,rgb,thermal}.tif
datos/drone/M3M_SAD_YYYY_MM_DD_{ndvi,ndwi,rgb}.tif
```

En la copia local, **Subir vuelos** permite añadir más predios con el código de la carpeta (por ejemplo `SAD` en `M3M_SAD_2026_10_16`). Esa pantalla no forma parte de la página publicada.

## Preparar y ver el mapa

```powershell
cd P:\proyectos_github\anillo_fruitsap
py -3 -m pip install -r requirements.txt

# Huellas de predio desde las ortofotos RGB (no hay polígonos de cuartel todavía)
py -3 scripts/data_prep/build_cuarteles_from_drone_rgb.py
py -3 scripts/data_prep/sync_predios_master.py

# Exportar dron a la web
py -3 scripts/static_site/export_data_ortho.py drone
py -3 scripts/static_site/augment_cuartel_timeseries.py --source drone

# Servidor local + subida de vuelos
py -3 scripts/local_server.py
```

- Mapa local: http://localhost:8091/pagina_web/index.html
- Subir vuelos (solo local): http://localhost:8091/pagina_web/procesar.html
- Página publicada: https://teleamb-upla.github.io/anillo_fruitsap/

No abras el sitio con `file://`. La página publicada muestra el mapa y el acceso de agricultores y asesores. Subir o editar vuelos y predios queda solo en el servidor local.

### Acceso de prueba

| Usuario | Contraseña | Rol |
|---|---|---|
| Equipo FruitSAP | FruitSAP | Asesor (ve todos los predios) |
| La Greda | Greda | Agricultor |
| Las Palmas | Palmas | Agricultor |
| Santa Adela | Adela | Agricultor |
| fruitsap | fruitsap | Asesor |

Clave para subir vuelos: `fruitsap_2027`

## Subir y procesar vuelos

La página `procesar.html` usa el servidor local y solo aparece en `localhost`. Busca carpetas `M3M_*`, `M3T_*` y `ZL2_*` en el NAS `Vuelos_Drones`, o permite elegir una carpeta de este equipo. En GitHub Pages esa interfaz no se muestra.

Si el vuelo tiene fotos y todavía no tiene productos, llama al proyecto hermano `dron_processing`. Luego copia los GeoTIFF/LAS a `datos/drone/` y los publica en el mapa.

## Satélite

Cuando existan mosaicos semanales:

```text
datos/satelite/S2_{S2_CODE}_Y{YYYY}_W{WW}.tif
```

activa `sources.sentinel2.enabled: true` en `config.yaml` y ejecuta:

```powershell
py -3 scripts/static_site/build_sentinel2_local.py --force
```
