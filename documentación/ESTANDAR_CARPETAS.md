# Estándar de carpetas del laboratorio

Este orden sirve para proyectos con datos, código, análisis, figuras, entregas y página web.

## Jerarquía

```text
proyecto/
├── README.md
├── config.yaml
├── requirements.txt
├── index.html                 # redirige a pagina_web/
├── data/                      # datos de entrada
├── scripts/                   # código
├── analisis/                  # un estudio por carpeta
│   └── <nombre_estudio>/
│       ├── run_*.py
│       ├── tablas/
│       └── figuras/
├── entregas/                  # productos para compartir o subir
├── pagina_web/                # todo lo que publica el sitio
│   ├── index.html
│   ├── explorador.html
│   ├── procesar.html
│   ├── assets/
│   └── data_static/
├── documentación/
└── logs/
```

Si un proyecto no tiene página web, se omite `pagina_web/`. Si no tiene entregas o análisis, esas carpetas se crean cuando hagan falta.

## Flujo

1. `data/` guarda los insumos.
2. `scripts/` transforma esos insumos.
3. `pagina_web/data_static/` recibe lo que consume el sitio.
4. `pagina_web/index.html`, `pagina_web/explorador.html` y `pagina_web/assets/` muestran esos datos.
5. `analisis/` lee `data/` y `pagina_web/data_static/`, y deja tablas y figuras del estudio.
6. `entregas/` guarda los productos finales para subir o compartir.

La página web lee solo `pagina_web/data_static/` y `pagina_web/assets/`. No lee `data/`.

## Qué va en cada carpeta

| Carpeta | Contenido |
|---|---|
| `data/` | GeoTIFF, vectores, tablas de origen, cultivos de prueba |
| `scripts/` | Python, PowerShell y scripts de Earth Engine |
| `pagina_web/` | HTML, assets y datos publicados del sitio |
| `analisis/` | Cada comparación o estudio, con sus tablas y figuras |
| `entregas/` | Paquetes listos, por ejemplo compuestos de vuelo |
| `documentación/` | Arquitectura, normas y este estándar |
| `logs/` | Registros de corridas |

## Aplicación en FruitSAP

- La página web quedó agrupada en `pagina_web/`: `index.html`, `explorador.html`, `procesar.html`, `assets/` y `data_static/`.
- `compuestos/` pasó a `entregas/compuestos/`.
- Los productos de subida siguen en `entregas/compuestos/vuelos_erick/`.
- `cultivos_prueba/` pasó a `datos/cultivos_prueba/`.
- `export_s2.js` pasó a `scripts/gee/export_s2.js`.
- El estudio NDVI dron vs Sentinel-2 quedó con `figuras/` y `tablas/`.

Para ver el mapa: `python scripts/local_server.py` y abrir `http://localhost:8090/pagina_web/index.html`.
Para elegir vuelos originales y publicarlos: `http://localhost:8090/pagina_web/procesar.html`.
