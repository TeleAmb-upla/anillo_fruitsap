/** Carpeta URL de esta página (p. ej. ``/`` o ``/anillo_fruitsap/``) para resolver ``data_static/`` bien con Live Server o http.server desde distintas rutas. */
function ficPageDirPrefix() {
    var p = window.location.pathname || '/';
    var i = p.lastIndexOf('/');
    return i <= 0 ? '/' : p.slice(0, i + 1);
}
const BASE = ficPageDirPrefix() + 'data_static';

/** Panel de diagnóstico satelital: ``?ficDebugSat=1`` en la URL. */
var FIC_SAT_DEBUG = /(?:^|[?&])ficDebugSat=1(?:&|$)/.test(window.location.search);
var ficSatDebugLog = [];
function ficSatDebug(tag, data) {
    if (!FIC_SAT_DEBUG) return;
    ficSatDebugLog.push({ t: Date.now(), tag: tag, data: data });
    if (ficSatDebugLog.length > 36) ficSatDebugLog.shift();
    var panel = document.getElementById('ficSatDebugPanel');
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'ficSatDebugPanel';
        panel.setAttribute('aria-live', 'polite');
        panel.style.cssText = 'position:fixed;bottom:8px;left:8px;max-width:min(440px,94vw);max-height:42vh;overflow:auto;z-index:99999;background:rgba(8,12,10,.92);color:#9d9;font:11px/1.35 monospace;padding:8px 10px;border:1px solid #4a6;pointer-events:none;white-space:pre-wrap;';
        document.body.appendChild(panel);
    }
    panel.textContent = ficSatDebugLog.map(function (e) {
        return e.tag + ': ' + JSON.stringify(e.data);
    }).join('\n');
}
function ficSatDebugSnapshot(label) {
    if (!FIC_SAT_DEBUG) return;
    function sideInfo(side, ov) {
        var el = ov && ov.getElement && ov.getElement();
        var img = el ? (el.tagName === 'IMG' ? el : el.querySelector('img')) : null;
        var pane = el && el.parentElement;
        var pr = pane ? pane.getBoundingClientRect() : {};
        var ir = el ? el.getBoundingClientRect() : {};
        return {
            side: side,
            file: img && img.src ? img.src.split('/').pop().split('?')[0] : null,
            nw: img ? img.naturalWidth : 0,
            ok: !!(img && img.complete && img.naturalWidth > 0),
            ir: { w: Math.round(ir.width || 0), h: Math.round(ir.height || 0) },
            pane: { w: Math.round(pr.width || 0), h: Math.round(pr.height || 0), clip: pane ? pane.style.clipPath : '' },
            clip: el ? el.style.clipPath : '',
            vis: el ? getComputedStyle(el).visibility : '',
            op: el ? getComputedStyle(el).opacity : '',
            pending: ov ? !!ov._ficClipPending : null,
        };
    }
    var mc = mapaSat && mapaSat.getContainer();
    var mr = mc ? mc.getBoundingClientRect() : {};
    ficSatDebug(label, {
        base: BASE,
        proto: window.location.protocol,
        predio: state.selectedPredio,
        source: state.selectedSource,
        split: isSatSplitMode(),
        stageHidden: document.getElementById('ficSatSplitStage') ? document.getElementById('ficSatSplitStage').hidden : null,
        inset: ficReadMapChromeInsetLeftPx(),
        insetEff: ficEffectiveMapChromeInsetPx(mr.width),
        map: { w: Math.round(mr.width || 0), h: Math.round(mr.height || 0) },
        ratio: state.satSwipeRatio,
        left: sideInfo('left', satOverlayLeft),
        right: sideInfo('right', satOverlayRight),
    });
}

/** Máximo zoom nativo tiles Esri World Imagery (coherente con ``maxNativeZoom`` del layer). */
const FIC_ESRI_MAX_NATIVE_ZOOM = 19;
/**
 * Zoom máximo con ráster sobre Esri: un nivel por debajo del nativo (z19) para un poco más de basemap visible
 * sin alejarse tanto como un tope bajo fijo.
 */
const FIC_RASTER_VIEW_MAX_ZOOM = FIC_ESRI_MAX_NATIVE_ZOOM - 1;
/** Tope de zoom manual (+) con basemap Esri; el encuadre inicial sigue limitado por ``FIC_RASTER_VIEW_MAX_ZOOM``. */
const FIC_MAP_USER_MAX_ZOOM = 24;

/** Desplaza leyendas y docks al área del mapa a la derecha del panel lateral flotante. */
function ficSyncMapChromeInset() {
    try {
        var panel = document.querySelector('.fic-side-panel');
        var stage = document.querySelector('.fic-map-stage');
        if (!panel || !stage) {
            ficSyncColorbarBottomOffset();
            return;
        }
        if (window.innerWidth <= 720) {
            document.documentElement.style.setProperty('--fic-map-chrome-inset-left', '0px');
            ficSyncColorbarBottomOffset();
            return;
        }
        var pr = panel.getBoundingClientRect();
        var sr = stage.getBoundingClientRect();
        var overlap = Math.max(0, pr.right - sr.left);
        var inset = overlap + 16;
        document.documentElement.style.setProperty('--fic-map-chrome-inset-left', Math.round(inset) + 'px');
    } catch (e) { /* noop */ }
    ficSyncColorbarBottomOffset();
}

/** Reserva medida del stack inferior (comparador satélite o dron en mapa principal). */
function ficSyncColorbarBottomOffset() {
    try {
        var stackEl = document.getElementById('ficSatBottomStack');
        var stackH = 0;
        if (stackEl && !stackEl.hidden) {
            stackH = Math.ceil(stackEl.getBoundingClientRect().height);
        }
        var split = document.getElementById('ficSatSplitStage');
        var stage = document.querySelector('.fic-map-stage');
        if (split && !split.hidden) {
            split.style.setProperty('--fic-sat-period-float-measured', stackH + 'px');
        } else if (split) {
            split.style.removeProperty('--fic-sat-period-float-measured');
        }
        if (stage && state.selectedSource === 'drone' && !isSatSplitMode() && stackH > 0) {
            stage.style.setProperty('--fic-sat-period-float-measured', stackH + 'px');
        } else if (stage && !(split && !split.hidden)) {
            stage.style.removeProperty('--fic-sat-period-float-measured');
        }
    } catch (e) { /* noop */ }
}

/** Reserva bajo el mapa el alto del gráfico abierto y reencuadra una sola vez al terminar. */
var _ficChartSpace = 0;
var _ficChartSpaceTimer = null;
function ficSyncChartSpace() {
    var stage = document.querySelector('.fic-map-stage');
    var stack = document.getElementById('ficSatBottomStack');
    if (!stage || !stack) return;
    if (_ficChartSpace === 0) return;
    _ficChartSpace = 0;
    stage.style.setProperty('--fic-chart-space', '0px');
}

/** En comparativa satélite el mapa principal está oculto: ocultar la nota superior del HUD. */
function ficSyncMapNoteVisibility() {
    var note = document.getElementById('mapNote');
    var title = document.getElementById('ficDroneMapTitle');
    if (!note) return;
    if (isSatSplitMode()) {
        note.hidden = true;
        note.textContent = '';
        return;
    }
    if (state.selectedSource === 'drone' && state.selectedPredio && title && !title.hidden) {
        note.hidden = true;
        return;
    }
    note.hidden = false;
}

/** Datos de origen: capa maestra de cuarteles (= ``cuarteles.geojson``). */
const SOURCE_DATA_ROOT = ficPageDirPrefix() + 'datos';
const LS_HIER = 'fic-hierarchy-level';
const LS_AUTH = 'ficAuthSession';
const HIERARCHY_LEVELS = {
    regional: { badge: 'Regional', appHint: 'Vista de alcance regional. Próximamente verás resúmenes agregados según el territorio bajo tu cargo.' },
    jefe_area: { badge: 'Jefe de área', appHint: 'Vista de coordinación: más adelante podrás filtrar oficinas o equipos bajo tu gestión.' },
    sat: { badge: 'SAT (asesoría técnica)', appHint: 'Vista alineada a un servicio de asesoría de zona.' },
    asesor: { badge: 'Asesor', appHint: 'Vista de asesor en terreno; podrás acotar a tu cartera de productores.' },
    agricultor: { badge: 'Agricultor', appHint: 'Vista centrada en tu predio: el mapa principal usa satélite; el dron aparece como opción cuando hay vuelos cargados para tu caso.' }
};
const NIVEL_LEGACY = { agricultor_satelital: 'agricultor', sensor: 'agricultor' };

/** Fuentes satélite publicadas en el manifiesto (S2 y/o S1). */
function satelliteSourceKeys() {
    var srcs = state.manifest && state.manifest.sources;
    if (!srcs) return [];
    var keys = [];
    if (srcs.sentinel2 && srcs.sentinel2.has_data) keys.push('sentinel2');
    if (srcs.sentinel1 && srcs.sentinel1.has_data) keys.push('sentinel1');
    if (!keys.length) {
        if (srcs.sentinel2) keys.push('sentinel2');
        else if (srcs.sentinel1) keys.push('sentinel1');
    }
    return keys;
}

function isSatelliteSourceKey(key) {
    return key === 'sentinel2' || key === 'sentinel1';
}

/** Clave de fuente satélite activa (S2 por defecto). */
function getSatelliteSourceKey() {
    var keys = satelliteSourceKeys();
    if (!keys.length) {
        var srcs = state.manifest && state.manifest.sources;
        if (!srcs) return null;
        var all = Object.keys(srcs);
        for (var i = 0; i < all.length; i++) {
            if (all[i] !== 'drone') return all[i];
        }
        return null;
    }
    if (keys.indexOf(state.satProduct) >= 0) return state.satProduct;
    state.satProduct = keys[0];
    return keys[0];
}

function syncSatProductSelect() {
    var block = document.getElementById('ficSatProductBlock');
    var sel = document.getElementById('ficSatProductSelect');
    if (!block || !sel) return;
    var keys = satelliteSourceKeys();
    var show = isSatelliteSourceKey(state.selectedSource) && keys.length > 1;
    block.hidden = !show;
    if (!show) return;
    Array.prototype.forEach.call(sel.options, function (opt) {
        opt.hidden = keys.indexOf(opt.value) < 0;
        opt.disabled = opt.hidden;
    });
    sel.value = getSatelliteSourceKey() || 'sentinel2';
}

const CBAR = {
    ndvi: { gradient: 'linear-gradient(to top,#a50026,#d73027,#f46d43,#fdae61,#fee08b,#ffffbf,#d9ef8b,#a6d96a,#66bd63,#1a9850,#006837)', label: 'Follaje (NDVI)' },
    ndwi: { gradient: 'linear-gradient(to top,#a50026,#d73027,#f46d43,#fdae61,#fee090,#ffffbf,#e0f3f8,#abd9e9,#74add1,#4575b4,#313695)', label: 'Agua (NDWI)' }
};

/** Gradientes CSS (``to top``: ``vmax`` arriba) por nombre de colormap en metadata. Las variantes ``*_r`` se invierten en ``ficColormapToGradient``. */
const FIC_CMAP = {
    RdYlGn: CBAR.ndvi.gradient,
    RdYlBu: CBAR.ndwi.gradient,
    YlGn: 'linear-gradient(to top,#ffffcc,#d9f0a3,#addd8e,#78c679,#41ab5d,#238443,#005a32)',
    Blues: 'linear-gradient(to top,#f7fbff,#deebf7,#c6dbef,#9ecae1,#6baed6,#3182bd,#08519c,#08306b)',
    RdPu: 'linear-gradient(to top,#fff7f3,#fde0dd,#fcc5c0,#fa9fb5,#f768a1,#dd3497,#ae017e,#7a0177,#49006a)',
    viridis: 'linear-gradient(to top,#440154,#482575,#414487,#355f8d,#2a788e,#21908d,#22a884,#44bf70,#7ad151,#bdd26c,#fde725)',
    Turbo: 'linear-gradient(to top,#300b3b,#462a7a,#365b8f,#277f8e,#1fa187,#4ac16d,#aadc32,#fde725,#fca636,#d4522a,#7a0403)',
};
const FIC_POLIGONO_TO_WETLAND = {
    'FRUITSAP-GRE-X': 'la_greda',
    'FRUITSAP-PAL-X': 'las_palmas',
    'FRUITSAP-SAD-X': 'santa_adela'
};

function ficPredioForCuartel(cid) {
    var id = ficTrim(cid);
    if (!id) return null;
    var idx = state.cuartelesIndex[id];
    if (idx && idx.predio_id) return String(idx.predio_id).toLowerCase();
    var row = (state.ficDbByCuartel || {})[id];
    if (row && row.predio_id) return String(row.predio_id).toLowerCase();
    var pv = row && ficTrim(row.poligono_vuelo || '').toUpperCase();
    if (pv && FIC_POLIGONO_TO_WETLAND[pv]) return FIC_POLIGONO_TO_WETLAND[pv];
    if (state.aoi && state.aoi.features) {
        for (var i = 0; i < state.aoi.features.length; i++) {
            var f = state.aoi.features[i];
            var props = f.properties || {};
            if (ficTrim(props.id_cuartel || '') !== id) continue;
            var widFeat = ficTrim(props.predio_id || '');
            if (widFeat) return widFeat.toLowerCase();
        }
    }
    return null;
}

function cuartelesForPredio(wid) {
    var w = String(wid || '').toLowerCase();
    if (!w) return [];
    var fromIdx = (state.cuartelesByPredio || {})[w];
    if (fromIdx && fromIdx.length) return fromIdx.slice();
    var out = [];
    var mp = state.ficDbByCuartel || {};
    Object.keys(mp).forEach(function (cid) {
        if (ficPredioForCuartel(cid) === w) out.push(cid);
    });
    out.sort();
    return out;
}

function cuartelDisplayLabel(cid) {
    var id = ficTrim(cid);
    if (!id) return '';
    var m = cuartelMetaForCuartel(id, null);
    var nom = /^\d+[a-z]?$/i.test(m.nom_cuartel) ? 'Cuartel ' + m.nom_cuartel : m.nom_cuartel;
    return m.cultivo ? (nom + ' · ' + m.cultivo) : nom;
}

function cuartelSuperficieHa(cid) {
    var m = cuartelMetaForCuartel(cid, null);
    var n = Number(m.superficie);
    return isFinite(n) ? n : null;
}

function cuartelMetaForCuartel(cid, featureProps) {
    var id = ficTrim(cid);
    var fp = featureProps || {};
    var idx = (state.cuartelesIndex || {})[id] || {};
    var row = (state.ficDbByCuartel || {})[id] || {};
    function pick() {
        var i;
        for (i = 0; i < arguments.length; i++) {
            var v = ficTrim(arguments[i]);
            if (v !== '') return v;
        }
        return '';
    }
    var sup = idx.superficie != null && ficTrim(String(idx.superficie)) !== ''
        ? idx.superficie
        : (row.superficie != null && ficTrim(String(row.superficie)) !== ''
            ? row.superficie
            : fp.superficie);
    return {
        nom_cuartel: pick(idx.nom_cuartel, row.nom_cuartel, fp.nom_cuartel, id),
        cultivo: pick(idx.cultivo, row.cultivo, fp.cultivo),
        nom_predio: pick(idx.nom_predio, row.nom_predio, fp.nom_predio),
        propietario: pick(row.propietario, fp.propietario, idx.propietario),
        superficie: sup
    };
}

async function loadCuartelesIndex() {
    state.cuartelesIndex = {};
    state.cuartelesByPredio = {};
    try {
        var doc = await fetchJson(BASE + '/cuarteles_index.json');
        state.cuartelesIndex = doc.cuarteles || {};
        state.cuartelesByPredio = doc.by_predio || {};
    } catch (e) {
        console.warn('cuarteles_index.json no disponible:', e.message || e);
    }
}

function listAllSelectableCuartels() {
    var idx = state.cuartelesIndex || {};
    var ids = Object.keys(idx);
    ids.sort();
    var allowed = prediosListedForSelect();
    if (!allowed.length) {
        var auth = state.authSession;
        return ids.filter(function (cid) {
            var wid = ficPredioForCuartel(cid);
            if (!wid || !isUiSelectablePredio(wid)) return false;
            if (auth && (auth.rol === 'asesor' || auth.rol === 'sat')) {
                return predioMatchesAdvisorFilter(wid, auth.nombre);
            }
            return true;
        });
    }
    return ids.filter(function (cid) {
        var wid = ficPredioForCuartel(cid);
        if (!wid || !isUiSelectablePredio(wid)) return false;
        return allowed.indexOf(wid) >= 0;
    });
}

function cuartelesForAgricultorName(agrName) {
    var target = ficTrim(agrName);
    if (!target) return listAllSelectableCuartels();
    return listAllSelectableCuartels().filter(function (cid) {
        var m = cuartelMetaForCuartel(cid, null);
        return m.propietario && m.propietario.localeCompare(target, 'es', { sensitivity: 'base' }) === 0;
    });
}

function cuartelesForCurrentContext() {
    if (needsAgricultorSelector() || (state.authSession && state.authSession.rol === 'agricultor')) {
        var agr = state.selectedAgricultorName;
        if (state.authSession && state.authSession.rol === 'agricultor' && !agr) {
            agr = state.authSession.nombre;
        }
        if (agr) return cuartelesForAgricultorName(agr);
    }
    return listAllSelectableCuartels();
}

/** Predios del usuario (o del agricultor elegido), en orden y sin repetir. */
function prediosInContext() {
    var seen = {};
    return cuartelesForCurrentContext().map(ficPredioForCuartel).filter(function (wid) {
        if (!wid || seen[wid]) return false;
        seen[wid] = true;
        return true;
    }).sort(function (a, b) {
        return ficPredioName(a).localeCompare(ficPredioName(b), 'es', { numeric: true });
    });
}

function cuartelesForSelectedPredio() {
    return cuartelesForCurrentContext().filter(function (cid) {
        return ficPredioForCuartel(cid) === state.selectedPredio;
    }).sort(function (a, b) {
        return cuartelDisplayLabel(a).localeCompare(cuartelDisplayLabel(b), 'es', { numeric: true });
    });
}

/** Nombre del predio sin códigos internos (p. ej. «La Ligua»). */
function ficPredioName(wid) {
    var w = String(wid || '').toLowerCase();
    var keys = ['sentinel2', 'drone', 'sentinel1'];
    for (var i = 0; i < keys.length; i++) {
        var meta = state.metadata[keys[i]];
        var info = meta && meta.predios && meta.predios[w];
        if (info && info.name) return String(info.name).split(' — ')[0];
    }
    return predioCodeLabel(w);
}

/** Deja siempre un predio válido elegido; el cuartel puede quedar en «todo el predio». */
function syncSelectionFromContext() {
    var ids = cuartelesForCurrentContext();
    if (state.selectedCuartel && ids.indexOf(state.selectedCuartel) >= 0) {
        state.selectedPredio = ficPredioForCuartel(state.selectedCuartel);
        return;
    }
    state.selectedCuartel = null;
    var wids = prediosInContext();
    if (!wids.length) {
        state.selectedPredio = null;
        return;
    }
    if (wids.indexOf(state.selectedPredio) < 0) state.selectedPredio = wids[0];
    var own = cuartelesForSelectedPredio();
    if (own.length === 1) state.selectedCuartel = own[0];
}

function ficFillSelect(sel, options, value) {
    sel.innerHTML = '';
    options.forEach(function (o) {
        var opt = document.createElement('option');
        opt.value = o[0];
        opt.textContent = o[1];
        sel.appendChild(opt);
    });
    sel.value = value || '';
}

function buildCuartelSelect() {
    var block = document.getElementById('ficCuartelPickBlock');
    var sel = document.getElementById('ficCuartelSelect');
    var predioBlock = document.getElementById('ficPredioPickBlock');
    var predioSel = document.getElementById('ficPredioSelect');
    if (!block || !sel || !predioBlock || !predioSel) return;
    syncSelectionFromContext();
    var wids = prediosInContext();
    predioBlock.hidden = wids.length < 2;
    ficFillSelect(predioSel, wids.map(function (w) { return [w, ficPredioName(w)]; }), state.selectedPredio);
    var ids = cuartelesForSelectedPredio();
    block.hidden = !ids.length;
    var hint = document.getElementById('ficCuartelHint');
    if (hint) hint.hidden = ids.length < 2;
    var options = ids.map(function (cid) {
        var ha = cuartelSuperficieHa(cid);
        return [cid, cuartelDisplayLabel(cid) + (ha != null ? ' (' + ha.toFixed(1).replace('.', ',') + ' ha)' : '')];
    });
    if (ids.length > 1) options.unshift(['', 'Todo el predio (' + ids.length + ' cuarteles)']);
    ficFillSelect(sel, options, state.selectedCuartel);
    if (!sel.dataset.ficBound) {
        sel.dataset.ficBound = '1';
        sel.addEventListener('change', function () { void applyCuartelSelection(sel.value); });
        predioSel.addEventListener('change', function () { void applyCuartelSelection('', predioSel.value); });
    }
}

function ficDroneCuartelIdsForTimeseries(wid) {
    if (state.selectedCuartel) return [state.selectedCuartel];
    var ids = cuartelesForPredio(wid);
    var base = ficTimeseriesForPredio(wid, 'drone');
    if (!base || !base.cuarteles) return ids.slice();
    return ids.filter(function (cid) { return !!base.cuarteles[cid]; });
}

function ficMedianOfNumbers(nums) {
    var arr = (nums || []).filter(function (v) { return v != null && isFinite(Number(v)); })
        .map(function (v) { return Number(v); })
        .sort(function (a, b) { return a - b; });
    if (!arr.length) return null;
    var mid = Math.floor(arr.length / 2);
    return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function ficAggregateDroneIndexFromCuarteles(base, cuartelIds, indexKey) {
    if (!base || !base.cuarteles || !cuartelIds.length) return null;
    var ix = String(indexKey || 'ndvi').toLowerCase();
    var byPeriodVals = {};
    var labelByPk = {};
    cuartelIds.forEach(function (cid) {
        var cu = base.cuarteles[cid];
        if (!cu || !cu.indices || !cu.indices[ix]) return;
        (cu.indices[ix].points || []).forEach(function (p) {
            var pk = ficDronePeriodKeyFromPoint(p);
            if (!pk) return;
            var v = Number(p.value);
            if (!isFinite(v)) return;
            if (!byPeriodVals[pk]) byPeriodVals[pk] = [];
            byPeriodVals[pk].push(v);
            if (!labelByPk[pk]) labelByPk[pk] = p.label || pk;
        });
    });
    var pks = Object.keys(byPeriodVals).sort();
    if (!pks.length) return null;
    var points = pks.map(function (pk) {
        var med = ficMedianOfNumbers(byPeriodVals[pk]);
        var label = labelByPk[pk] || pk;
        return {
            date: pk,
            label: label,
            year: parseInt(String(pk).slice(0, 4), 10) || 0,
            season_key: 'vuelo',
            season_label: label,
            period_key: pk,
            value: med != null ? Math.round(med * 10000) / 10000 : null
        };
    });
    var flightMeds = points.map(function (p) { return p.value; });
    var histMed = ficMedianOfNumbers(flightMeds);
    if (histMed != null) histMed = Math.round(histMed * 10000) / 10000;
    return {
        points: points,
        metrics: { historical_mean: histMed, historical_median: histMed }
    };
}

function ficTsEntryForSelection(predio) {
    var isDrone = state.selectedSource === 'drone';
    var base = ficTimeseriesForPredio(predio, isDrone ? 'drone' : state.selectedSource);
    if (!base) return null;
    var cid = state.selectedCuartel;
    if (cid) {
        if (base.cuarteles && base.cuarteles[cid]) {
            var cu = base.cuarteles[cid];
            if (!isDrone) {
                var chartBand = satChartBand();
                if (cu[chartBand] || cu[String(chartBand).toUpperCase()]) return cu;
                return null;
            }
            return cu;
        }
        return null;
    }
    if (!isDrone) return base;
    var cids = ficDroneCuartelIdsForTimeseries(predio);
    var predioCuCount = cuartelesForPredio(predio).length;
    if (cids.length && base.cuarteles && (cids.length > 1 || (cids.length === 1 && predioCuCount > 1))) {
        var indices = {};
        var ixKeys = {};
        cids.forEach(function (id) {
            var cu = base.cuarteles[id];
            if (!cu || !cu.indices) return;
            Object.keys(cu.indices).forEach(function (k) { ixKeys[k] = true; });
        });
        Object.keys(ixKeys).forEach(function (k) {
            var agg = ficAggregateDroneIndexFromCuarteles(base, cids, k);
            if (agg && agg.points.length) indices[k] = agg;
        });
        if (Object.keys(indices).length) {
            return {
                _aggregated: true,
                _cuartelIds: cids.slice(),
                indices: indices
            };
        }
    }
    if (cids.length === 1 && base.cuarteles && base.cuarteles[cids[0]]) {
        return base.cuarteles[cids[0]];
    }
    return base;
}

function ficChartSeriesForBand(tsEntry, band, sourceKey) {
    if (!tsEntry) return null;
    var src = sourceKey || state.selectedSource;
    if (src === 'drone') {
        var ik = String(band || 'ndvi').toLowerCase();
        return tsEntry.indices && tsEntry.indices[ik] ? tsEntry.indices[ik] : null;
    }
    if (tsEntry[band]) return tsEntry[band];
    var u = String(band || '').toUpperCase();
    return tsEntry[u] || null;
}

function ficSyncMetricsChartChrome(forceRedraw) {
    ficSyncBottomTimeseriesChrome();
    var stack = document.getElementById('ficSatBottomStack');
    var toggle = document.getElementById('ficSatChartToggle');
    if (!toggle) return;
    if (stack && !stack.hidden) {
        if (forceRedraw || satChartIsOpen()) updateSatChartDock(true);
    }
}

function ficReverseLinearGradient(grad) {
    var m = /^linear-gradient\(\s*to\s+top\s*,\s*(.+)\)\s*$/i.exec(String(grad).trim());
    if (!m) return grad;
    var stops = m[1].split(',').map(function (s) { return s.trim(); }).filter(Boolean).reverse();
    return 'linear-gradient(to top,' + stops.join(',') + ')';
}

function ficColormapToGradient(name) {
    var n = name != null ? String(name).trim() : '';
    if (!n) return FIC_CMAP_DEFAULT;
    if (FIC_CMAP[n]) return FIC_CMAP[n];
    var nl = n.toLowerCase();
    for (var k in FIC_CMAP) {
        if (k.toLowerCase() === nl) return FIC_CMAP[k];
    }
    if (n.length > 2 && n.slice(-2).toLowerCase() === '_r') {
        var base = n.slice(0, -2);
        if (FIC_CMAP[base]) return ficReverseLinearGradient(FIC_CMAP[base]);
        for (var j in FIC_CMAP) {
            if (j.toLowerCase() === base.toLowerCase()) return ficReverseLinearGradient(FIC_CMAP[j]);
        }
    }
    return FIC_CMAP_DEFAULT;
}

/** Resuelve entrada de ``indices`` con distinta capitalización. */
function ficIndexMeta(meta, idxKey) {
    var ix = meta && meta.indices ? meta.indices : {};
    if (idxKey == null || idxKey === '') return null;
    if (ix[idxKey]) return ix[idxKey];
    var l = String(idxKey).toLowerCase();
    var u = String(idxKey).toUpperCase();
    if (ix[l]) return ix[l];
    if (ix[u]) return ix[u];
    var keys = Object.keys(ix);
    for (var i = 0; i < keys.length; i++) {
        if (String(keys[i]).toLowerCase() === l) return ix[keys[i]];
    }
    return null;
}

function ficFormatLegendScalar(v) {
    if (v == null || v === '') return '';
    var n = Number(v);
    if (!isFinite(n)) return String(v);
    if (n === 0) return '0';
    var a = Math.abs(n);
    if (a >= 10000 || (a < 0.001 && a > 0)) return n.toExponential(2).replace('+', '');
    return (Math.round(n * 10000) / 10000).toString();
}

/** Muestra u oculta la leyenda vertical según metadata del índice (``vmin``/``vmax`` en escala del producto). */
function ficApplyColorbar(meta, idxKey) {
    var colorbar = document.getElementById('colorbarBox');
    var gEl = document.getElementById('cbGradient');
    var tEl = document.getElementById('cbTitle');
    var minEl = document.getElementById('cbMin');
    var maxEl = document.getElementById('cbMax');
    if (!colorbar || !gEl || !tEl || !minEl || !maxEl) return;
    var idxMeta = ficIndexMeta(meta, idxKey);
    if (!idxMeta || idxMeta.visual_only) {
        colorbar.style.display = 'none';
        return;
    }
    var vmin = idxMeta.vmin;
    var vmax = idxMeta.vmax;
    if (vmin == null || vmax == null) {
        colorbar.style.display = 'none';
        return;
    }
    var vn = Number(vmin);
    var vx = Number(vmax);
    if (!isFinite(vn) || !isFinite(vx)) {
        colorbar.style.display = 'none';
        return;
    }
    var cmap = idxMeta.colormap != null ? String(idxMeta.colormap) : '';
    var gradient = ficColormapToGradient(cmap);
    gEl.style.background = gradient;
    tEl.textContent = ficLayerName(idxKey);
    minEl.textContent = ficFormatLegendScalar(vmin);
    maxEl.textContent = ficFormatLegendScalar(vmax);
    colorbar.style.display = 'flex';
}

/** Leyenda térmica dron: rango P0–P100 guardado en metadata del raster activo. */
function ficApplyDroneThermalLegend(raster) {
    var colorbar = document.getElementById('colorbarBox');
    var gEl = document.getElementById('cbGradient');
    var tEl = document.getElementById('cbTitle');
    var minEl = document.getElementById('cbMin');
    var maxEl = document.getElementById('cbMax');
    if (!colorbar || !gEl || !tEl || !minEl || !maxEl) return;
    var visual = raster && raster.visual ? raster.visual : null;
    if (!visual || visual.stretch_p0 == null || visual.stretch_p100 == null) {
        colorbar.style.display = 'none';
        return;
    }
    var vn = Number(visual.stretch_p0);
    var vx = Number(visual.stretch_p100);
    if (!isFinite(vn) || !isFinite(vx)) {
        colorbar.style.display = 'none';
        return;
    }
    gEl.style.background = ficColormapToGradient(visual.colormap || 'Turbo');
    tEl.textContent = visual.legend_label || 'Térmica';
    var unit = visual.legend_unit ? (' ' + String(visual.legend_unit)) : '';
    minEl.textContent = ficFormatThermalLegendScalar(vn) + unit;
    maxEl.textContent = ficFormatThermalLegendScalar(vx) + unit;
    colorbar.style.display = 'flex';
}

function ficFormatThermalLegendScalar(v) {
    if (v == null || v === '') return '';
    var n = Number(v);
    if (!isFinite(n)) return String(v);
    var a = Math.abs(n);
    if (a >= 100) return (Math.round(n * 10) / 10).toString();
    if (a >= 10) return (Math.round(n * 10) / 10).toString();
    return (Math.round(n * 100) / 100).toString();
}

/** Leyenda escalar LiDAR (canopy, intensidad…) — misma lógica que fondecyt_puc. */
/** ¿Mostrar el selector de atributo LiDAR? Solo dron + capa LiDAR. */
function ficIsLidarAttrPanelActive() {
    return state.selectedSource === 'drone' &&
        String(state.mapLayerKind || '').toLowerCase() === 'lidar';
}

function ficSyncLidarAttrPanelVisibility() {
    var wrap = document.getElementById('ficLidarAttrFields');
    if (!wrap) return;
    var show = ficIsLidarAttrPanelActive();
    wrap.hidden = !show;
    wrap.style.display = show ? '' : 'none';
    wrap.setAttribute('aria-hidden', show ? 'false' : 'true');
}

function ficApplyLidarLegends() {
    var rgbLegend = document.getElementById('lidarRgbLegend');
    var colorbar = document.getElementById('colorbarBox');
    var gEl = document.getElementById('cbGradient');
    var tEl = document.getElementById('cbTitle');
    var minEl = document.getElementById('cbMin');
    var maxEl = document.getElementById('cbMax');
    if (rgbLegend) {
        rgbLegend.hidden = true;
        rgbLegend.style.display = 'none';
        rgbLegend.setAttribute('aria-hidden', 'true');
    }
    if (typeof FicLidar3d !== 'undefined') {
        FicLidar3d.applyClassLegend(false);
    }
    if (!colorbar || !gEl || !tEl || !minEl || !maxEl) return;
    colorbar.style.display = 'none';
    if (state.selectedSource !== 'drone' || !ficIsLidarAttrPanelActive()) {
        return;
    }
    var attrId = state.lidarAttribute || 'rgb';
    var im = (typeof FicLidar3d !== 'undefined') ? FicLidar3d.lidarAttrMeta(attrId) : null;
    if (im && im.type === 'rgb') {
        if (rgbLegend) {
            rgbLegend.hidden = false;
            rgbLegend.style.display = 'flex';
            rgbLegend.setAttribute('aria-hidden', 'false');
        }
        return;
    }
    if (im && im.type === 'categorical') {
        if (typeof FicLidar3d !== 'undefined') FicLidar3d.applyClassLegend(true);
        return;
    }
    var lim = (typeof FicLidar3d !== 'undefined') ? FicLidar3d.stretchForAttr(attrId) : {};
    var vn = Number(lim.vmin);
    var vx = Number(lim.vmax);
    if (!isFinite(vn) || !isFinite(vx) || vx <= vn) {
        return;
    }
    if (typeof FicLidar3d.scalarLegendGradientCss === 'function') {
        gEl.style.background = FicLidar3d.scalarLegendGradientCss();
    } else {
        gEl.style.background = ficColormapToGradient(im && im.colormap ? im.colormap : 'viridis');
    }
    tEl.textContent = FicLidar3d.attrName(attrId);
    var unit = attrId === 'canopy' ? ' m' : '';
    minEl.textContent = ficFormatLegendScalar(vn) + unit;
    maxEl.textContent = ficFormatLegendScalar(vx) + unit;
    colorbar.style.display = 'flex';
}

let mapa, aoiLayer, rasterOverlay;
let rasterDroneRgb = null;
let rasterDroneIndex = null;
const state = {
    manifest: null,
    /** Geometrías maestras de cuarteles (``datos/vectores/cuarteles/cuarteles.geojson`` → ``data_static``). */
    aoi: null,
    datasets: {},
    metadata: {},
    selectedSource: null,
    /** ``sentinel2`` | ``sentinel1`` cuando el origen es satélite. */
    satProduct: 'sentinel2',
    selectedPredio: null,
    hierarchyLevel: null,
    authSession: null,
    selectedAgricultorName: null,
    mapLayerKind: 'ndvi',
    mapPeriodKey: null,
    ficDbByPredio: {},
    ficDbByCuartel: {},
    cuartelesIndex: {},
    cuartelesByPredio: {},
    selectedCuartel: null,
    // Comparativa satelital (un mapa, divisor)
    satViewMode: 'monthly',
    satLeftMonth: null,
    satLeftWeek: null,
    satChartBand: null,
    /** Índice numérico del gráfico dron (``ndvi``, ``ndwi``…). */
    droneChartBand: null,
    /** ``week`` | ``month``: qué serie muestra el dock del gráfico comparativo (alineado con ``satViewMode``). */
    satChartSeries: 'month',
    /** 0..1 opacidad de NDVI/NDWI sobre RGB (solo dron). */
    droneIndexOpacity: 1.0,
    lidarAttribute: 'rgb',
    /** Tamaño de puntos LiDAR en píxeles de pantalla (1–8; default ~DJI Terra). */
    lidarPointSizePx: 3.5,
    /** 0..1 posición del divisor desde la izquierda del mapa (izquierda = ráster referencia). */
    satSwipeRatio: 0.5,
    /** Último contexto predio|fuente|periodKey para el que se hizo fitBounds al WebP en el mapa principal. */
    _lastMapFitContextKey: null,
    /** Firma predio|modo|leftCK|rightCK del último fitBounds en el mapa comparativo satelital. */
    _satMapFitSig: null,
    /** Firma del último par de overlays satélite aplicado (evita saltos de fit sin repintar). */
    _satOverlaySig: null,
    /** Sin recorte CSS en capas satelitales (solo con ``?ficSatNoClip=1``). */
    _ficSatNoClip: false
};

window.addEventListener('resize', function () {
    ficSyncMapChromeInset();
    if (mapa) mapa.invalidateSize({ animate: false });
    if (mapaSat) mapaSat.invalidateSize({ animate: false });
    applySatSwipeClip();
    ficSyncColorbarBottomOffset();
});

function ficTrim(v) {
    return String(v === undefined || v === null ? '' : v).trim();
}

function needsAgricultorSelector() {
    var auth = state.authSession;
    var h = state.hierarchyLevel;
    if (h === 'agricultor') return false;
    return !!(auth && (auth.rol === 'asesor' || auth.rol === 'sat') && (h === 'asesor' || h === 'sat'));
}

function syncAgricultorPickBlockVisibility() {
    var block = document.getElementById('ficAgricultorPickBlock');
    if (!block) return;
    block.hidden = !needsAgricultorSelector();
}

function agricultorNamesInAdvisorPortfolio() {
    var seen = {};
    var names = [];
    prediosListedForSelect().forEach(function (wid) {
        var n = agricultorNameForPredio(wid);
        if (!n) return;
        var key = n.toLocaleLowerCase('es');
        if (seen[key]) return;
        seen[key] = true;
        names.push(n);
    });
    names.sort(function (a, b) {
        return a.localeCompare(b, 'es', { sensitivity: 'base' });
    });
    return names;
}

function agricultorNameForPredio(wid) {
    var row = getFicDbRow(wid);
    if (row && ficTrim(row.nombre_agricultor)) return ficTrim(row.nombre_agricultor);
    var cids = cuartelesForPredio(wid);
    if (cids.length) {
        var m = cuartelMetaForCuartel(cids[0], null);
        if (m && ficTrim(m.propietario)) return ficTrim(m.propietario);
    }
    return '';
}

function ficEscapeHtml(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function ficDbCodigoPredioLookup(wid) {
    var lbl = String(predioCodeLabel(wid) || '').replace(/\s+/g, '').toUpperCase();
    return lbl || String(wid || '').trim().toUpperCase();
}

function getFicDbRow(wid) {
    var k = ficDbCodigoPredioLookup(wid);
    var row = (state.ficDbByPredio || {})[k] || null;
    if (row) return row;
    var cids = cuartelesForPredio(wid);
    if (!cids.length) return null;
    var cu = (state.ficDbByCuartel || {})[cids[0]] || {};
    var m = cuartelMetaForCuartel(cids[0], null);
    var agr = ficTrim(cu.propietario || m.propietario || '');
    var ases = ficTrim(cu.asesor || '');
    if (!agr && !ases) return null;
    return {
        codigo_predio: k,
        nombre_agricultor: agr,
        nombre_sat_asesor: ases,
        nom_predio: ficTrim(cu.nom_predio || m.nom_predio || ''),
        poligono_vuelo: ficTrim(cu.poligono_vuelo || '')
    };
}

function firstAsesorNameFromDb() {
    var mp = state.ficDbByPredio || {};
    var ks = Object.keys(mp);
    for (var i = 0; i < ks.length; i++) {
        var nm = ficTrim(mp[ks[i]].nombre_sat_asesor || '');
        if (nm) return nm;
    }
    return '';
}

function predioMatchesAdvisorFilter(wid, advisorName) {
    if (!ficTrim(advisorName)) return true;
    var row = getFicDbRow(wid);
    var a = row && ficTrim(row.nombre_sat_asesor);
    if (!a) return false;
    return a.localeCompare(advisorName, 'es', { sensitivity: 'base' }) === 0;
}

/** Tocar un cuartel en el mapa lo elige; tocarlo de nuevo vuelve a todo el predio. */
function ficPickCuartelFromMap(cid) {
    var next = ficTrim(state.selectedCuartel || '') === cid ? '' : cid;
    if (!next && cuartelesForPredio(state.selectedPredio).length < 2) return;
    var sel = document.getElementById('ficCuartelSelect');
    if (sel) sel.value = next;
    if (!satChartIsOpen()) {
        satChartSetOpen(true);
        updateSatChartDock();
    }
    void applyCuartelSelection(next);
}

async function applyCuartelSelection(cid, predioId) {
    var myGen = ++_ficCuartelApplyGen;
    var prevWid = state.selectedPredio;
    var prevCid = state.selectedCuartel;
    state.selectedCuartel = ficTrim(cid) || null;
    if (predioId) state.selectedPredio = predioId;
    syncSelectionFromContext();

    if (prevWid !== state.selectedPredio) state.mapPeriodKey = null;
    if (prevWid !== state.selectedPredio || prevCid !== state.selectedCuartel) {
        state._lastMapFitContextKey = null;
        state._satMapFitSig = null;
        state._satOverlaySig = null;
        ficResetSatOverlaySig();
    }
    buildCuartelSelect();
    var switched = await ensureMapSourceMatchesPillsPolicy();
    if (switched || myGen !== _ficCuartelApplyGen) return;
    refreshMapLayerState();
    updateWelcomeBanner();
    syncSourcePillsDom();
    renderAll({ forceMapRefresh: true });
    ficSyncMetricsChartChrome(true);
}

var _ficSourceLoads = {};
/** Descarga serie y metadata de una fuente en paralelo; las llamadas simultáneas comparten la descarga. */
function loadSourceData(key) {
    if (state.datasets[key] && state.metadata[key]) return Promise.resolve();
    if (!_ficSourceLoads[key]) {
        var source = state.manifest.sources[key];
        _ficSourceLoads[key] = Promise.all([
            source.timeseries_path ? fetchJson(BASE + '/' + source.timeseries_path) : {},
            source.metadata_path ? fetchJson(BASE + '/' + source.metadata_path) : {}
        ]).then(function (res) {
            state.datasets[key] = normalizeSourcePayload(res[0]);
            state.metadata[key] = normalizeSourcePayload(res[1]);
        }).catch(function (e) {
            delete _ficSourceLoads[key];
            throw e;
        });
    }
    return _ficSourceLoads[key];
}

/** Sin datos de dron la app sigue funcionando con satélite. */
function ensureDroneDatasetLoaded() {
    if (!state.manifest || !state.manifest.sources.drone) return Promise.resolve(false);
    return loadSourceData('drone').then(function () { return true; }, function (e) {
        console.warn('No se cargaron los datos de dron:', e.message || e);
        return false;
    });
}

/** Excluye predios solo demostración de la UI (p. ej. ``lote_demo`` / capa Demo). */
function isUiSelectablePredio(wid) {
    return String(wid || '').toLowerCase() !== 'lote_demo';
}

/** Claves de predio del desplegable (misma metadata, sin demostración). */
function prediosListedForSelect() {
    // Lista estable: no depende de si se mira satélite o dron.
    var known = Object.keys(state.cuartelesByPredio || {});
    var list = (known.length ? known : currentPredios()).filter(isUiSelectablePredio);
    var auth = state.authSession;
    if (!auth || !auth.nombre) return list;
    if (auth.rol === 'agricultor') {
        return list.filter(function (wid) {
            var a = agricultorNameForPredio(wid);
            return a && a.localeCompare(auth.nombre, 'es', { sensitivity: 'base' }) === 0;
        });
    }
    if (auth.rol === 'asesor' || auth.rol === 'sat') {
        return list.filter(function (wid) {
            return predioMatchesAdvisorFilter(wid, auth.nombre);
        });
    }
    return list;
}

function readAuthSession() {
    try {
        var raw = sessionStorage.getItem(LS_AUTH);
        if (!raw) return null;
        var s = JSON.parse(raw);
        if (!s || !ficTrim(s.nombre) || !ficTrim(s.nivel)) return null;
        return s;
    } catch (e) {
        return null;
    }
}

function clearAuthSession() {
    try { sessionStorage.removeItem(LS_AUTH); } catch (e) { /* ignore */ }
    state.authSession = null;
}

function applyAuthSessionToUi() {
    var auth = state.authSession;
    if (!auth) return;
    if (auth.rol === 'agricultor') {
        state.selectedAgricultorName = auth.nombre;
    }
}

function manifestDroneAvailable() {
    var d = state.manifest && state.manifest.sources && state.manifest.sources.drone;
    return !!(d && d.has_data && state.metadata && state.metadata.drone);
}

function predioHasDroneData(wid) {
    var dm = state.metadata.drone;
    if (!dm || !dm.predios) return false;
    var info = dm.predios[String(wid || '').toLowerCase()];
    if (!info) return false;
    if ((info.n_periods || 0) > 0) return true;
    if (info.status === 'ready') return true;
    return false;
}

/** ¿El predio elegido tiene vuelos de dron? */
function contextShowsDronePill() {
    return manifestDroneAvailable() && predioHasDroneData(state.selectedPredio);
}

function syncSourcePillsDom() {
    var wrap = document.getElementById('ficSourcePillsWrap');
    var bSat = document.getElementById('ficPillSatellite');
    var bDrone = document.getElementById('ficPillDrone');
    var note = document.getElementById('ficPillDroneNote');
    var hasDrone = contextShowsDronePill();
    var onDrone = state.selectedSource === 'drone';
    wrap.hidden = false;
    bSat.hidden = !getSatelliteSourceKey();
    bDrone.disabled = !hasDrone;
    note.textContent = hasDrone ? 'Más detalle' : 'Sin vuelos aquí';
    bSat.setAttribute('aria-pressed', String(!onDrone));
    bDrone.setAttribute('aria-pressed', String(onDrone));
    bSat.classList.toggle('fic-origin-picker__opt--active', !onDrone);
    bDrone.classList.toggle('fic-origin-picker__opt--active', onDrone);
    syncSatProductSelect();
    ficSyncLidarAttrPanelVisibility();
}

function ficBindSourcePills() {
    var bSat = document.getElementById('ficPillSatellite');
    var bDrone = document.getElementById('ficPillDrone');
    if (!bSat || bSat.dataset.ficBound) return;
    bSat.dataset.ficBound = '1';
    bDrone.dataset.ficBound = '1';
    bSat.addEventListener('click', function () {
        var sk = getSatelliteSourceKey();
        if (sk) void setSource(sk);
    });
    bDrone.addEventListener('click', function () {
        if (contextShowsDronePill()) void setSource('drone');
    });
    var prod = document.getElementById('ficSatProductSelect');
    if (prod && !prod.dataset.ficBound) {
        prod.dataset.ficBound = '1';
        prod.addEventListener('change', function () {
            var v = prod.value;
            if (!isSatelliteSourceKey(v) || satelliteSourceKeys().indexOf(v) < 0) {
                syncSatProductSelect();
                return;
            }
            state.satProduct = v;
            void setSource(v);
        });
    }
}

/** Promedio espacial del último vuelo en series dron para un índice numérico (NDVI, NDWI…). */
function latestSpatialMeanFromTimeseries(wid, indexKey, cidOpt) {
    var ik = String(indexKey || 'ndvi').toLowerCase();
    var wkey = String(wid || state.selectedPredio || '').toLowerCase();
    var wl = state.datasets.drone && state.datasets.drone.predios
        ? state.datasets.drone.predios[wkey]
        : null;
    if (!wl) return null;
    var tsEntry = wl;
    var cid = cidOpt != null ? cidOpt : state.selectedCuartel;
    if (cid && wl.cuarteles && wl.cuarteles[cid]) tsEntry = wl.cuarteles[cid];
    var ix = ficChartSeriesForBand(tsEntry, ik, 'drone');
    if (!ix) return null;
    if (ix.metrics && ix.metrics.latest != null && ix.metrics.latest.value != null) {
        return Number(ix.metrics.latest.value);
    }
    var pts = ix.points || [];
    if (!pts.length) return null;
    var best = pts[0];
    var rank = '';
    pts.forEach(function (p1) {
        var cand = /\d{8}/.test(String(p1.period_key || ''))
            ? String(p1.period_key)
            : String(p1.date || p1.period_key || '');
        if (cand > rank) {
            rank = cand;
            best = p1;
        }
    });
    return best && best.value != null ? Number(best.value) : null;
}

function latestDroneNdviMean(wid) {
    return latestSpatialMeanFromTimeseries(wid, 'ndvi');
}

function buildCuartelPopupHtml(cid, featureProps) {
    var m = cuartelMetaForCuartel(cid, featureProps);
    var ha = Number(m.superficie);
    var haStr = isFinite(ha) ? fmtHa(ha) : '—';
    var html = '<div class="fic-cuartel-popup">';
    html += '<div class="fic-cuartel-popup__title">' + ficEscapeHtml(cuartelDisplayLabel(cid)) + '</div>';
    if (m.cultivo) {
        html += '<div class="fic-cuartel-popup__row"><span class="fic-cuartel-popup__label">Cultivo · </span>' + ficEscapeHtml(m.cultivo) + '</div>';
    }
    html += '<div class="fic-cuartel-popup__row"><span class="fic-cuartel-popup__label">Superficie · </span><b>' + haStr + '</b></div>';
    if (m.propietario) {
        html += '<div class="fic-cuartel-popup__row"><span class="fic-cuartel-popup__label">Propietario · </span>' + ficEscapeHtml(m.propietario) + '</div>';
    }
    if (m.nom_predio) {
        html += '<div class="fic-cuartel-popup__row"><span class="fic-cuartel-popup__label">Predio · </span>' + ficEscapeHtml(ficPredioName(ficPredioForCuartel(cid))) + '</div>';
    }
    html += '</div>';
    return html;
}

function buildPolygonTooltipHtml(widLower, nomeMeta, metaPredioInfo) {
    var row = getFicDbRow(widLower);
    var agr = row && ficTrim(row.nombre_agricultor) !== '' ? ficEscapeHtml(row.nombre_agricultor) : '—';
    var ases = row && ficTrim(row.nombre_sat_asesor) !== '' ? ficEscapeHtml(row.nombre_sat_asesor) : '—';
    var nome = ficEscapeHtml(nomeMeta);
    var ndvi = latestDroneNdviMean(widLower);
    var meanStr =
        ndvi != null && isFinite(ndvi)
            ? '<br><b>Promedio espacial NDVI</b> (último vuelo dron): <b>' + ndvi.toFixed(4) + '</b>'
            : '';
    return (
        '<div style="font-family:Source Sans 3,sans-serif;line-height:1.65"><b>' +
        nome +
        '</b><br>' +
        'Agricultor: <b>' +
        agr +
        '</b><br>Asesor: <b>' +
        ases +
        '</b><br>Superficie: <b>' +
        fmtHa(metaPredioInfo.area_ha) +
        '</b><br>Última capa disponible: <b>' +
        ficEscapeHtml(metaPredioInfo.last_period || '—') +
        '</b>' +
        meanStr +
        '</div>'
    );
}

function parseAndStoreFicDatabaseCsv(text) {
    var mp = {};
    var byCuartel = {};
    var lines = text.split(/\r?\n/);
    if (lines.length < 2) {
        state.ficDbByPredio = mp;
        state.ficDbByCuartel = byCuartel;
        return;
    }
    var header = lines[0].split(',').map(function (h) { return ficTrim(h); });
    var idx = {};
    header.forEach(function (h, i) { idx[h] = i; });
    var isLegacy = idx.codigo_predio !== undefined && idx.nombre_agricultor !== undefined;
    var poligonoToCodes = {
        'FRUITSAP-GRE-X': ['M3M_GRE'],
        'FRUITSAP-PAL-X': ['M3M_PAL'],
        'FRUITSAP-SAD-X': ['M3M_SAD']
    };
    var i = 1;
    for (; i < lines.length; i++) {
        var ln = lines[i];
        if (!ficTrim(ln)) continue;
        var parts = ln.split(',');
        if (isLegacy) {
            var code = ficTrim(parts[idx.codigo_predio] || parts[0] || '').toUpperCase();
            if (!code) continue;
            mp[code] = {
                codigo_predio: code,
                nombre_agricultor: ficTrim(parts[idx.nombre_agricultor] || ''),
                nombre_sat_asesor: ficTrim(parts[idx.nombre_sat_asesor] || ''),
                nombre_jefe_area: ficTrim(parts[idx.nombre_jefe_area] || ''),
                nombre_jefe_regional: ficTrim(parts[idx.nombre_jefe_regional] || '')
            };
            continue;
        }
        var cid = ficTrim(parts[idx.id_cuartel] || '');
        var pv = ficTrim(parts[idx.poligono_vuelo] || '').toUpperCase();
        var prop = ficTrim(parts[idx.propietario] || '');
        var asesor = ficTrim(parts[idx.asesor] || '');
        var nomPredio = ficTrim(parts[idx.nom_predio] || '');
        var nomCuartel = ficTrim(parts[idx.nom_cuartel] || '');
        var cultivo = ficTrim(parts[idx.cultivo] || '');
        var sup = ficTrim(parts[idx.superficie] || '');
        var widGuess = FIC_POLIGONO_TO_WETLAND[pv] || null;
        if (cid) {
            byCuartel[cid] = {
                id_cuartel: cid,
                nom_cuartel: nomCuartel,
                cultivo: cultivo,
                nom_predio: nomPredio,
                propietario: prop,
                superficie: sup,
                asesor: asesor,
                poligono_vuelo: pv,
                predio_id: widGuess
            };
        }
        var codes = poligonoToCodes[pv] || [];
        var j;
        for (j = 0; j < codes.length; j++) {
            mp[codes[j]] = {
                codigo_predio: codes[j],
                nombre_agricultor: prop,
                nombre_sat_asesor: asesor,
                nom_predio: nomPredio,
                poligono_vuelo: pv
            };
        }
    }
    state.ficDbByPredio = mp;
    state.ficDbByCuartel = byCuartel;
}

async function loadFicDatabaseCsv() {
    state.ficDbByPredio = {};
    state.ficDbByCuartel = {};
    var urls = [BASE + '/fic_database.csv', SOURCE_DATA_ROOT + '/fic_database.csv'];
    var u = 0;
    for (; u < urls.length; u++) {
        try {
            var r = await fetch(urls[u], { cache: 'no-cache' });
            if (!r.ok) continue;
            parseAndStoreFicDatabaseCsv(await r.text());
            return;
        } catch (e) {
            console.warn('fic_database.csv no disponible (' + urls[u] + '):', e.message || e);
        }
    }
}

function updateWelcomeBanner() {
    var el = document.getElementById('ficWelcomeBanner');
    if (!el) return;
    var k = state.hierarchyLevel;
    var needsWelcome = k === 'agricultor' || k === 'asesor' || k === 'sat';
    if (!needsWelcome) {
        el.hidden = true;
        el.textContent = '';
        return;
    }
    el.hidden = false;
    var row = getFicDbRow(state.selectedPredio);
    if (k === 'agricultor') {
        var na = (state.authSession && ficTrim(state.authSession.nombre)) ||
            (row && ficTrim(row.nombre_agricultor) !== '' ? ficTrim(row.nombre_agricultor) : '') ||
            agricultorNameForPredio(state.selectedPredio);
        el.textContent = na ? 'Hola, ' + na + '.' : 'Hola.';
    } else {
        var asz = (state.authSession && ficTrim(state.authSession.nombre)) ||
            (row && ficTrim(row.nombre_sat_asesor) !== '' ? ficTrim(row.nombre_sat_asesor) : '') ||
            firstAsesorNameFromDb();
        el.textContent = asz ? 'Hola, ' + asz + '.' : 'Hola.';
    }
}

function setHierarchyContextHint(key) {
    const hi = document.getElementById('ficHierarchyContextHint');
    if (!hi) return;
    if (key === 'agricultor' || key === 'asesor' || key === 'sat') {
        hi.hidden = true;
        hi.textContent = '';
        updateWelcomeBanner();
        return;
    }
    const meta = HIERARCHY_LEVELS[key];
    const t = meta && meta.appHint ? String(meta.appHint).trim() : '';
    if (!t) {
        hi.hidden = true;
        hi.textContent = '';
    } else {
        hi.textContent = t;
        hi.hidden = false;
    }
    var wel = document.getElementById('ficWelcomeBanner');
    if (wel) {
        wel.hidden = true;
        wel.textContent = '';
    }
}

/** En el celular el panel parte cerrado para dejar ver el mapa. */
function ficBindPanelToggle() {
    var panel = document.getElementById('ficSidePanel');
    var btn = document.getElementById('ficPanelToggle');
    btn.addEventListener('click', function () {
        var open = panel.classList.toggle('fic-side-panel--open');
        btn.setAttribute('aria-expanded', String(open));
        btn.textContent = open ? 'Ver mapa' : 'Opciones';
    });
}

async function initFromQuery() {
    state.authSession = readAuthSession();
    if (!state.authSession) {
        window.location.replace('index.html?v=20261229k');
        return;
    }
    var allowedRoles = { agricultor: 1, asesor: 1, sat: 1 };
    if (!allowedRoles[state.authSession.rol]) {
        clearAuthSession();
        window.location.replace('index.html?v=20261229k');
        return;
    }
    var gate = document.getElementById('ficBackToGate');
    if (gate && !gate.dataset.ficBound) {
        gate.dataset.ficBound = '1';
        gate.addEventListener('click', function (ev) {
            clearAuthSession();
        });
    }
    var raw = new URLSearchParams(window.location.search).get('nivel');
    var sessionNivel = state.authSession.nivel || 'agricultor';
    if (!HIERARCHY_LEVELS[sessionNivel]) {
        clearAuthSession();
        window.location.replace('index.html?v=20261229k');
        return;
    }
    var key = sessionNivel;
    if (key !== raw) {
        try { history.replaceState(null, '', '?nivel=' + encodeURIComponent(key)); } catch (e) {}
    }
    state.hierarchyLevel = key;
    try { localStorage.setItem(LS_HIER, key); } catch (e) {}
    const meta = HIERARCHY_LEVELS[key];
    const badgeEl = document.getElementById('ficHierarchyBadge');
    if (badgeEl) badgeEl.textContent = meta.badge;
    setHierarchyContextHint(key);
    document.body.setAttribute('data-hierarchy', key);
    document.title = 'Monitoreo Agrícola · ' + meta.badge;
    applyAuthSessionToUi();
    ficBindPanelToggle();
    new ResizeObserver(ficSyncChartSpace).observe(document.getElementById('ficSatBottomStack'));
    ficBusy('Cargando tu mapa…');
    try {
        await loadManifest();
        initMap();
        ficBindSourcePills();
        bindSatChartControls();
        await setSource(getSatelliteSourceKey() || 'drone');
        if (!state.selectedPredio) {
            ficFail('Tu usuario todavía no tiene predios asociados. Avisa al equipo de FruitSAP.', function () { window.location.reload(); });
        }
    } catch (e) {
        console.error(e);
        ficFail('No pudimos cargar el mapa. Revisa la conexión y vuelve a intentar.', function () { window.location.reload(); });
    }
}

window.addEventListener('load', function () { initFromQuery(); });

// ============================================================
// Comparativa satelital: un mapa + divisor entre dos rásteres
// ============================================================

var mapaSat = null;
var satOverlayLeft = null, satOverlayRight = null;
var _satSwipeDividerBound = false;

/** ¿La fuente activa es satélite con metadata de vista dividida? */
function isSatSplitMode() {
    if (!state.selectedSource) return false;
    var sm = state.metadata[state.selectedSource];
    return !!(sm && sm.view_modes);
}

function normalizeSourcePayload(payload) {
    if (!payload || typeof payload !== 'object') return payload;
    if (!payload.predios && payload.wetlands) payload.predios = payload.wetlands;
    if (!payload.wetlands && payload.predios) payload.wetlands = payload.predios;
    return payload;
}

function getSatMeta() {
    return normalizeSourcePayload(state.metadata[state.selectedSource] || {});
}

/** Devuelve la banda activa para el side-by-side (sigue al selector ``mapIndex`` cuando aplica). */
function satBand() {
    var indices = getSatMeta().indices || {};
    var keys = Object.keys(indices);
    var sel = String(state.mapLayerKind || '').toUpperCase();
    if (sel && keys.indexOf(sel) >= 0) return sel;
    if (state.selectedSource === 'sentinel1') {
        if (keys.indexOf('RVI') >= 0) return 'RVI';
        return keys[0] || 'RVI';
    }
    if (keys.indexOf('NDVI') >= 0) return 'NDVI';
    if (keys.indexOf('ndvi') >= 0) return 'ndvi';
    return keys[0] || 'NDVI';
}

/** Construye un descriptor de raster: ``{visual: {path, bounds, opacity}, label, n}``.
 *  La metadata compacta solo guarda ``{p,l,n}``; bounds vienen de ``predios[predio]``. */
function satRasterEntryValid(entry) {
    return !!(entry && entry.p && Number(entry.n) > 0);
}

function satFindRaster(predio, compositeKey, band) {
    if (!compositeKey || !predio || !band) return null;
    var sm = getSatMeta();
    var rasters = sm.rasters || {};
    var key = (predio + '_' + compositeKey + '_' + band).toLowerCase();
    var entry = rasters[key];
    if (!satRasterEntryValid(entry)) return null;
    var wl = (sm.predios || sm.wetlands || {})[String(predio).toLowerCase()] || {};
    var bounds = wl.leaflet_bounds;
    if (!bounds || bounds.length !== 2) return null;
    var defaults = sm.raster_defaults || {};
    return {
        label: entry.l || '',
        n_inputs: entry.n || 0,
        visual: {
            path: entry.p,
            bounds: bounds,
            render_mode: defaults.render_mode || 'smooth',
            opacity: defaults.opacity != null ? defaults.opacity : 0.88,
        },
    };
}

/** Devuelve la config de view_mode (templates de composite_key) y el valor activo del pill. */
function satViewModeMeta(viewMode) {
    var vm = (getSatMeta().view_modes || {})[viewMode || 'monthly'];
    return vm || {};
}

function satCurrentPillValue(viewMode) {
    if (viewMode === 'monthly') return state.satLeftMonth;
    if (viewMode === 'weekly') return state.satLeftWeek;
    return null;
}

/** Sustituye {year}, {month:02d}, {week:02d} en el template. */
function satFormatComposite(template, vars) {
    if (!template) return null;
    return template
        .replace('{year}', vars.year != null ? vars.year : '')
        .replace('{month:02d}', vars.month != null ? String(vars.month).padStart(2, '0') : '')
        .replace('{month}', vars.month != null ? String(vars.month) : '')
        .replace('{week:02d}', vars.week != null ? String(vars.week).padStart(2, '0') : '')
        .replace('{week}', vars.week != null ? String(vars.week) : '');
}

/** Composite key del panel ``side`` para un mes/semana concreto (sin leer ``state``). */
function satCompositeKeyForPill(side, viewMode, pillValue) {
    var vm = satViewModeMeta(viewMode);
    if (viewMode === 'monthly') {
        var m = pillValue != null ? pillValue : 1;
        if (side === 'left') {
            return satFormatComposite(vm.left_composite_template || 'monthly_hist_{month:02d}', { month: m });
        }
        return satFormatComposite(vm.right_composite_template || 'monthly_current_{month:02d}', { month: m });
    }
    if (viewMode === 'weekly') {
        var w = pillValue != null ? pillValue : 1;
        if (side === 'left') {
            return satFormatComposite(vm.left_composite_template || 'weekly_hist_W{week:02d}', { week: w });
        }
        return satFormatComposite(vm.right_composite_template || 'weekly_current_W{week:02d}', { week: w });
    }
    return null;
}

/** Composite key del panel ``side`` ('left' | 'right'): izquierda histórico, derecha actual (misma ventana temporal). */
function satCompositeKeyForSide(side, viewMode) {
    return satCompositeKeyForPill(side, viewMode, satCurrentPillValue(viewMode));
}

/** ¿Hay al menos un ráster satélite (histórico o actual) para mes/semana ``pillValue``? */
function predioHasSatRasterForPill(wid, viewMode, pillValue, band) {
    if (!wid || pillValue == null) return false;
    var b = band || satBand();
    return !!(satFindRaster(wid, satCompositeKeyForPill('left', viewMode, pillValue), b) ||
        satFindRaster(wid, satCompositeKeyForPill('right', viewMode, pillValue), b));
}

/** ¿El mes/semana del selector está más allá del último período completo con datos actuales? */
function ficSatPillBeyondLastComplete(viewMode, pillValue) {
    var sm = getSatMeta();
    if (viewMode === 'monthly') {
        var lcm = sm.last_complete_month && sm.last_complete_month.month;
        if (lcm != null && Number(pillValue) > Number(lcm)) return true;
    } else if (viewMode === 'weekly') {
        var lcw = sm.last_complete_week && sm.last_complete_week.week;
        if (lcw != null && Number(pillValue) > Number(lcw)) return true;
    }
    return false;
}

/** ¿Hay dato del año actual para mes/semana ``pillValue`` (serie + raster válido)? */
function ficSatHasCurrentDataForPill(wid, viewMode, pillValue, band) {
    if (!wid || pillValue == null) return false;
    if (ficSatPillBeyondLastComplete(viewMode, pillValue)) return false;
    var b = band || satBand();
    var ck = satCompositeKeyForPill('right', viewMode, pillValue);
    var ts = ficTsEntryForSelection(wid);
    var bandKey = String(b || '').toUpperCase();
    var series = ts && (ts[bandKey] || ts[b] || ts[String(b).toLowerCase()]);
    if (!series || !series.current_year) return false;
    var cy = series.current_year;
    if (viewMode === 'weekly') {
        var weeks = series.weeks || [];
        var wi = weeks.indexOf(pillValue);
        if (wi < 0) return false;
        var vals = cy.values_by_week || [];
        var v = wi < vals.length ? vals[wi] : null;
        if (v == null || !isFinite(Number(v))) return false;
    } else if (viewMode === 'monthly') {
        var mi = Number(pillValue) - 1;
        if (!isFinite(mi) || mi < 0) return false;
        var mvals = cy.values_by_month || [];
        var mv = mi < mvals.length ? mvals[mi] : null;
        if (mv == null || !isFinite(Number(mv))) return false;
    } else {
        return false;
    }
    return !!satFindRaster(wid, ck, b);
}

/** Ráster del lado actual: solo si hay dato válido y archivo distinto al histórico. */
function ficSatResolveRightRaster(predio, viewMode, pill, band) {
    if (!predio || pill == null) return null;
    if (!ficSatHasCurrentDataForPill(predio, viewMode, pill, band)) return null;
    var rightCK = satCompositeKeyForPill('right', viewMode, pill);
    var leftCK = satCompositeKeyForPill('left', viewMode, pill);
    if (!rightCK || rightCK === leftCK) return null;
    var rightR = satFindRaster(predio, rightCK, band);
    if (!rightR) return null;
    var leftR = satFindRaster(predio, leftCK, band);
    if (leftR && leftR.visual && rightR.visual
        && String(leftR.visual.path) === String(rightR.visual.path)) {
        return null;
    }
    return rightR;
}

function ficSatRightOverlayStillValid(overlay) {
    if (!overlay) return false;
    var viewMode = state.satViewMode || 'monthly';
    var pill = satCurrentPillValue(viewMode);
    var band = satBand();
    var predio = state.selectedPredio;
    var rightCK = satCompositeKeyForPill('right', viewMode, pill);
    if (!ficSatHasCurrentDataForPill(predio, viewMode, pill, band)) return false;
    if (overlay._ficSatCompositeKey && overlay._ficSatCompositeKey !== rightCK) return false;
    return !!ficSatResolveRightRaster(predio, viewMode, pill, band);
}

/** Cuarteles para recorte en comparador satelital: solo el cuartel seleccionado. */
function ficSatCuartelIdsForClip() {
    var cid = ficTrim(state.selectedCuartel || '');
    return cid ? [cid] : [];
}

/** Meses/semanas del selector temporal que tienen imagen para el predio y banda activos. */
function satTemporalItemsWithRaster(viewMode, band, predio) {
    var vm = satViewModeMeta(viewMode);
    var raw = viewMode === 'weekly' ? (vm.weeks || []) : (vm.months || []);
    var wid = predio || state.selectedPredio;
    if (!wid) return raw.slice();
    var b = band || satBand();
    var filtered = raw.filter(function (v) {
        return predioHasSatRasterForPill(wid, viewMode, v, b);
    });
    return filtered.length ? filtered : raw.slice();
}

/** Si el mes/semana activo no tiene imagen, salta al más cercano que sí tenga. */
function ensureSatMapPeriodHasRaster() {
    if (!isSatSplitMode() || !state.selectedPredio) return;
    var viewMode = state.satViewMode || 'monthly';
    ensureSatLeftDefaults();
    clampSatPillToViewModeItems(viewMode);
    var band = satBand();
    var wid = state.selectedPredio;
    ficSatApplyAutoPillForPredio(viewMode, wid, band);
    var pill = satCurrentPillValue(viewMode);
    if (predioHasSatRasterForPill(wid, viewMode, pill, band)) return;
    var items = satTemporalItemsWithRaster(viewMode, band, wid);
    if (!items.length) return;
    var allItems = viewMode === 'weekly'
        ? (satViewModeMeta(viewMode).weeks || [])
        : (satViewModeMeta(viewMode).months || []);
    var idx = allItems.indexOf(pill);
    if (idx < 0) idx = 0;
    var pick = null;
    for (var d = 0; d < allItems.length && !pick; d++) {
        var candIdx = [];
        if (d === 0) candIdx.push(idx);
        else {
            if (idx - d >= 0) candIdx.push(idx - d);
            if (idx + d < allItems.length) candIdx.push(idx + d);
        }
        for (var ci = 0; ci < candIdx.length; ci++) {
            var v = allItems[candIdx[ci]];
            if (items.indexOf(v) >= 0) {
                pick = v;
                break;
            }
        }
    }
    if (pick == null) pick = items[items.length - 1];
    if (viewMode === 'monthly') state.satLeftMonth = pick;
    else state.satLeftWeek = pick;
}

/** Garantiza que ``state.satLeftMonth/Week`` tengan defaults razonables (a partir de metadata). */
function ensureSatLeftDefaults() {
    var sm = getSatMeta();
    var vmW = (sm.view_modes && sm.view_modes.weekly) || {};
    if (!state.satViewMode) state.satViewMode = 'monthly';
    if (!state._satAutoPill) state._satAutoPill = {};
    if (state.satLeftMonth == null) {
        var lcm = sm.last_complete_month && sm.last_complete_month.month;
        state.satLeftMonth = lcm || ((new Date()).getMonth() || 12);
        state._satAutoPill.monthly = { value: state.satLeftMonth, predio: null };
    }
    if (state.satLeftWeek == null) {
        var lcw = (sm.last_complete_week && sm.last_complete_week.week) || vmW.default_week;
        if (!lcw) {
            var jan1 = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
            var doy = Math.floor((Date.now() - jan1.getTime()) / 86400000);
            lcw = Math.max(1, Math.min(52, Math.ceil(doy / 7)));
        }
        state.satLeftWeek = lcw;
        state._satAutoPill.weekly = { value: state.satLeftWeek, predio: null };
    }
}

/** Último mes/semana (hasta el último período completo) con imagen actual válida para el predio. */
function ficSatLatestPillWithCurrentData(wid, viewMode, band) {
    var vm = satViewModeMeta(viewMode);
    var items = viewMode === 'weekly' ? (vm.weeks || []) : (vm.months || []);
    for (var i = items.length - 1; i >= 0; i--) {
        if (ficSatHasCurrentDataForPill(wid, viewMode, items[i], band)) return items[i];
    }
    return null;
}

/** Mientras el usuario no mueva el selector, el período por defecto sigue al último con dato actual del predio
 *  (p. ej. si la última semana completa quedó cubierta de nubes). */
function ficSatApplyAutoPillForPredio(viewMode, wid, band) {
    var auto = state._satAutoPill && state._satAutoPill[viewMode];
    if (!auto || !wid) return;
    var pill = satCurrentPillValue(viewMode);
    if (auto.value !== pill || auto.predio === wid) return;
    var latest = ficSatLatestPillWithCurrentData(wid, viewMode, band);
    if (latest != null) {
        if (viewMode === 'monthly') state.satLeftMonth = latest;
        else state.satLeftWeek = latest;
    }
    auto.value = satCurrentPillValue(viewMode);
    auto.predio = wid;
}

function mapFitContextKey() {
    return String(state.selectedPredio || '') + '|' + String(state.selectedSource || '')
        + '|' + String(state.mapLayerKind || '') + '|' + String(state.mapPeriodKey || '')
        + '|' + String(state.selectedCuartel || '');
}

var _ficClipDebounceTimer = null;
var _ficClipRetryCount = 0;
var _ficSatOverlaySig = '';

/** Firma del par left|right para evitar recrear overlays en cada frame del slider. */
function ficSatOverlayUpdateSig(viewMode, predio, band, pill) {
    var leftCK = satCompositeKeyForPill('left', viewMode, pill);
    var hasRight = ficSatHasCurrentDataForPill(predio, viewMode, pill, band);
    var rightCK = hasRight ? satCompositeKeyForPill('right', viewMode, pill) : '';
    return String(predio || '') + '|' + String(viewMode || '') + '|' + String(band || '')
        + '|' + String(pill || '') + '|' + String(leftCK || '') + '|' + String(rightCK || '');
}

function ficResetSatOverlaySig() {
    _ficSatOverlaySig = '';
}

/** Actualiza overlays satélite solo si cambió mes/semana/banda (evita parpadeo al arrastrar). */
function ficUpdateSatCompareOverlays(opts) {
    opts = opts || {};
    if (!mapaSat || !isSatSplitMode()) return;
    var viewMode = state.satViewMode || 'monthly';
    var predio = state.selectedPredio;
    var band = satBand();
    var pill = satCurrentPillValue(viewMode);
    var sig = ficSatOverlayUpdateSig(viewMode, predio, band, pill);
    if (!opts.force && sig === _ficSatOverlaySig) {
        applySatSwipeClip();
        return;
    }
    _ficSatOverlaySig = sig;
    var leftCK = satCompositeKeyForPill('left', viewMode, pill);
    var leftRaster = predio ? satFindRaster(predio, leftCK, band) : null;
    _setSatOverlay('left', leftRaster, leftCK);
    var rightCK = satCompositeKeyForPill('right', viewMode, pill);
    var rightRaster = ficSatResolveRightRaster(predio, viewMode, pill, band);
    _setSatOverlay('right', rightRaster, rightCK);
    ficSyncSatRightNoDataNote();
    applySatSwipeClip();
}

function ficSatRasterImageUrl(raster) {
    if (!raster || !raster.visual || !raster.visual.path) return '';
    return BASE + '/' + raster.visual.path;
}

function ficSatOverlayForSide(side) {
    return side === 'left' ? satOverlayLeft : satOverlayRight;
}

function ficSetSatOverlayRef(side, overlay) {
    if (side === 'left') satOverlayLeft = overlay;
    else satOverlayRight = overlay;
}

function ficBindRasterOverlayRecovery(overlay, map) {
    if (!overlay || overlay._ficRecoveryBound) return;
    overlay._ficRecoveryBound = true;
    overlay._ficLoadRetries = 0;
    function tryBindImg() {
        var el = overlay.getElement && overlay.getElement();
        var img = el ? (el.tagName === 'IMG' ? el : el.querySelector('img')) : null;
        if (!img || img._ficRecoveryBound) return;
        img._ficRecoveryBound = true;
        img.addEventListener('error', function onErr() {
            if (overlay._ficLoadRetries >= 3) return;
            overlay._ficLoadRetries += 1;
            var base = String(img.src || '').split('?')[0];
            if (!base) return;
            setTimeout(function () {
                if (!map || !overlay._map) return;
                img.removeEventListener('error', onErr);
                img.src = base + '?_r=' + Date.now();
            }, 300 * overlay._ficLoadRetries);
        });
    }
    overlay.on('add', tryBindImg);
    tryBindImg();
}

/** Aplica recortes tras el mapa e imágenes terminar de reposicionarse (evita mapa en blanco al cambiar fecha/capa). */
function ficScheduleRasterCuartelClips() {
    if (_ficClipDebounceTimer) clearTimeout(_ficClipDebounceTimer);
    _ficClipDebounceTimer = setTimeout(function () {
        _ficClipDebounceTimer = null;
        ficSyncRasterCuartelClips();
    }, 32);
}

/** Firma del encuadre del mapa satelital: solo predio + cuartel (+ modo temporal). */
function ficSatMapFitContextKey() {
    return String(state.selectedPredio || '') + '|' + String(state.selectedCuartel || '')
        + '|' + String(state.satViewMode || 'monthly');
}

function clampSatPillToViewModeItems(viewMode) {
    var sm = getSatMeta();
    var vm = (sm.view_modes || {})[viewMode] || {};
    if (viewMode === 'monthly') {
        var months = vm.months || [];
        if (months.length && months.indexOf(state.satLeftMonth) < 0) {
            state.satLeftMonth = months[0];
        }
    } else if (viewMode === 'weekly') {
        var weeks = vm.weeks || [];
        if (weeks.length && weeks.indexOf(state.satLeftWeek) < 0) {
            state.satLeftWeek = weeks[0];
        }
    }
}

/** Un solo mapa Leaflet: base + dos rásteres (clip en el de referencia) + divisor arrastrable. */
function initSatCompareMap() {
    if (mapaSat) return;
    if (!document.getElementById('mapaSatCompare')) return;
    var iv = ficGetMapInitialView();
    var center = iv.center;
    var zoom = iv.zoom;
    if (mapa) {
        var mc = mapa.getCenter();
        center = [mc.lat, mc.lng];
        zoom = mapa.getZoom();
    }
    mapaSat = L.map('mapaSatCompare', { center: center, zoom: zoom, zoomControl: false, maxZoom: FIC_MAP_USER_MAX_ZOOM, attributionControl: false });
    mapaSat.createPane('ficSatRasterRight');
    mapaSat.getPane('ficSatRasterRight').style.zIndex = '650';
    mapaSat.createPane('ficSatRasterLeft');
    mapaSat.getPane('ficSatRasterLeft').style.zIndex = '651';
    ficEnsureSatRasterPaneLayout();
    mapaSat.on('resize', ficEnsureSatRasterPaneLayout);
    mapaSat.createPane('ficSatAoiPane');
    mapaSat.getPane('ficSatAoiPane').style.zIndex = '680';
    mapaSat.createPane('ficSatOutlinePane');
    mapaSat.getPane('ficSatOutlinePane').style.zIndex = '685';
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 24, maxNativeZoom: FIC_ESRI_MAX_NATIVE_ZOOM,
    }).addTo(mapaSat);
    L.control.zoom({ position: 'topright' }).addTo(mapaSat);
    mapaSat.on('move zoom moveend zoomend', applySatSwipeClip);
    ficEnsureRasterClipMapListeners(mapaSat, 'sat');
    bindSatSwipeDivider();
    if (mapa) {
        var mb = mapa.getBounds();
        if (mb && mb.isValid()) mapaSat.fitBounds(mb, { animate: false });
    } else if (iv.bounds && iv.bounds.isValid()) {
        mapaSat.fitBounds(iv.bounds.pad(0.12), { animate: false });
    }
}

function ficSatSplitScreenX() {
    var stage = document.getElementById('ficSatMapStage');
    if (!stage) return null;
    var sr = stage.getBoundingClientRect();
    if (sr.width <= 0) return null;
    var insetPx = ficEffectiveMapChromeInsetPx(sr.width);
    var ratio = state.satSwipeRatio;
    if (ratio == null || !isFinite(ratio)) ratio = 0.5;
    ratio = Math.min(1, Math.max(0, ratio));
    return sr.left + insetPx + ratio * Math.max(1, sr.width - insetPx);
}

/** Panes satelitales: sin forzar tamaño (pane 0×0 + clip-path funciona en la mayoría de navegadores). */
function ficEnsureSatRasterPaneLayout() {
    if (!mapaSat) return;
    ['ficSatRasterLeft', 'ficSatRasterRight'].forEach(function (name) {
        var pane = mapaSat.getPane(name);
        if (!pane) return;
        pane.style.pointerEvents = 'none';
    });
}

function ficClearSatPaneSplitClip() {
    if (!mapaSat) return;
    var paneL = mapaSat.getPane('ficSatRasterLeft');
    var paneR = mapaSat.getPane('ficSatRasterRight');
    if (paneL) paneL.style.clipPath = '';
    if (paneR) paneR.style.clipPath = '';
}

/** Split histórico/actual: máscara alineada al divisor vertical en pantalla. */
function ficApplySatSplitMaskOnEl(el, side) {
    if (!el || !side) return false;
    var splitX = ficSatSplitScreenX();
    if (splitX == null) return false;
    return ficApplyRasterSwipeMask({ getElement: function () { return el; } }, splitX, side);
}

/** Modo sin recorte CSS (más compatible). Activar split con ``?ficSatSplit=1``. */
function ficSatResolveNoClipDefault() {
    return /(?:^|[?&])ficSatNoClip=1(?:&|$)/.test(window.location.search);
}

/** Sin recorte split/polígono: solo WebP a bounds del predio (``?ficSatNoClip=1``). */
function ficSatFallbackShowRasters() {
    if (!mapaSat || !isSatSplitMode()) return;
    state._ficSatNoClip = true;
    ficClearSatPaneSplitClip();
    [satOverlayLeft, satOverlayRight].forEach(function (ov) {
        if (!ov) return;
        var el = ov.getElement && ov.getElement();
        if (el) {
            el.style.clipPath = '';
            ficClearRasterSwipeMask(el);
        }
        ficShowSatOverlay(ov, { clearMask: true });
    });
    ficSatDebug('noClipMode', {});
}

function ficShowSatOverlay(overlay, opts) {
    opts = opts || {};
    if (!overlay) return;
    overlay._ficClipPending = false;
    var op = overlay._ficTargetOpacity != null ? overlay._ficTargetOpacity : 0.88;
    if (overlay.setOpacity) overlay.setOpacity(op);
    var el = overlay.getElement && overlay.getElement();
    if (el) {
        el.style.visibility = 'visible';
        el.style.display = '';
        el.style.opacity = String(op);
        if (el.style.clipPath === 'inset(100%)') el.style.clipPath = '';
        if (opts.clearMask) ficClearRasterSwipeMask(el);
    }
}

function ficHideSatOverlay(overlay) {
    if (!overlay) return;
    if (overlay.setOpacity) overlay.setOpacity(0);
    var el = overlay.getElement && overlay.getElement();
    if (el) {
        el.style.visibility = 'hidden';
        ficClearRasterSwipeMask(el);
    }
}

function ficClearRasterSwipeMask(el) {
    if (!el) return;
    el.style.maskImage = '';
    el.style.webkitMaskImage = '';
    el.style.maskSize = '';
    el.style.webkitMaskSize = '';
}

/** Máscara rectangular del swipe: histórico visible a la izquierda, actual a la derecha. */
function ficApplyRasterSwipeMask(overlay, splitScreenX, side) {
    var el = overlay && overlay.getElement && overlay.getElement();
    if (!el) return false;
    if (!ficOverlayImageReady(el)) {
        return false;
    }
    var ir = el.getBoundingClientRect();
    if (ir.width <= 0) {
        return false;
    }
    var stop = ((splitScreenX - ir.left) / ir.width) * 100;
    stop = Math.max(0, Math.min(100, stop));
    var s = stop.toFixed(2) + '%';
    var mask = side === 'left'
        ? ('linear-gradient(to right, #000 0, #000 ' + s + ', transparent ' + s + ')')
        : ('linear-gradient(to right, transparent 0, transparent ' + s + ', #000 ' + s + ')');
    el.style.maskImage = mask;
    el.style.webkitMaskImage = mask;
    el.style.maskSize = '100% 100%';
    el.style.webkitMaskSize = '100% 100%';
    return true;
}

function ficPaintSatCompareSide(overlay, side) {
    if (!overlay) return;
    if (side === 'right' && !ficSatRightOverlayStillValid(overlay)) return;
    var el = overlay.getElement && overlay.getElement();
    if (!el) return;
    var img = el.tagName === 'IMG' ? el : el.querySelector('img');
    if (!img) return;
    if (!img.complete || !img.naturalWidth) {
        if (side === 'right') ficHideSatOverlay(overlay);
        img.addEventListener('load', function () {
            ficScheduleRasterCuartelClips();
        }, { once: true });
        img.addEventListener('error', function () {
            ficSatDebug('imgError', { side: side, src: img.src });
            if (side === 'right') ficHideSatOverlay(overlay);
        }, { once: true });
        return;
    }
    if (state._ficSatNoClip) {
        ficShowSatOverlay(overlay);
        el.style.clipPath = '';
        ficClearRasterSwipeMask(el);
        return;
    }
    var satCids = ficSatCuartelIdsForClip();
    if (satCids.length) {
        var sized = (el.offsetWidth || 0) >= 8 && (el.offsetHeight || 0) >= 8;
        if (sized) {
            if (!ficApplyCuartelClipToOverlay(overlay, mapaSat, { noHide: true, cuartelIds: satCids })) {
                el.style.clipPath = '';
            }
        } else {
            el.style.clipPath = '';
        }
    } else {
        el.style.clipPath = '';
    }
    ficApplySatSplitMaskOnEl(el, side);
    ficShowSatOverlay(overlay);
}

function applySatSwipeClip() {
    var ratio = state.satSwipeRatio;
    if (ratio == null || !isFinite(ratio)) ratio = 0.5;
    ratio = Math.min(1, Math.max(0, ratio));
    state.satSwipeRatio = ratio;

    var stage = document.getElementById('ficSatMapStage');
    var line = document.getElementById('ficSatSwipeLine');
    var grip = document.getElementById('ficSatSwipeGrip');
    var splitX = ficSatSplitScreenX();
    if (line && stage && splitX != null) {
        var sr = stage.getBoundingClientRect();
        line.style.left = ((splitX - sr.left) / Math.max(1, sr.width) * 100) + '%';
    }
    if (grip) grip.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    ficSyncSatCompareYearLabelVisibility();

    if (!mapaSat) return;
    ficEnsureSatRasterPaneLayout();
    ficClearSatPaneSplitClip();

    ficPaintSatCompareSide(satOverlayLeft, 'left');
    ficPaintSatCompareSide(satOverlayRight, 'right');
    ficSatDebugSnapshot('applySatSwipeClip');

    requestAnimationFrame(function () {
        ficPaintSatCompareSide(satOverlayLeft, 'left');
        ficPaintSatCompareSide(satOverlayRight, 'right');
    });
}

function bindSatSwipeDivider() {
    if (_satSwipeDividerBound) return;
    var grip = document.getElementById('ficSatSwipeGrip');
    var track = document.getElementById('ficSatMapStage');
    if (!grip || !track) return;
    _satSwipeDividerBound = true;

    function ratioFromClientX(clientX) {
        var r = track.getBoundingClientRect();
        if (r.width <= 0) return state.satSwipeRatio;
        var insetPx = ficEffectiveMapChromeInsetPx(r.width);
        var usable = Math.max(1, r.width - insetPx);
        return Math.min(1, Math.max(0, (clientX - r.left - insetPx) / usable));
    }

    function startDrag(ev) {
        if (ev.type === 'mousedown' && ev.button !== 0) return;
        ev.preventDefault();
        function move(ev2) {
            if (ev2.type === 'touchmove' && ev2.cancelable) ev2.preventDefault();
            var x = ev2.clientX != null ? ev2.clientX : (ev2.touches && ev2.touches[0] ? ev2.touches[0].clientX : null);
            if (x == null) return;
            state.satSwipeRatio = ratioFromClientX(x);
            applySatSwipeClip();
        }
        function end() {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            document.removeEventListener('touchmove', move);
            document.removeEventListener('touchend', end);
            document.removeEventListener('touchcancel', end);
        }
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', end);
        document.addEventListener('touchmove', move, { passive: false });
        document.addEventListener('touchend', end);
        document.addEventListener('touchcancel', end);
        move(ev);
    }

    grip.addEventListener('mousedown', startDrag);
    grip.addEventListener('touchstart', startDrag, { passive: false });

    grip.addEventListener('keydown', function (e) {
        var step = e.shiftKey ? 0.08 : 0.03;
        if (e.key === 'ArrowLeft' || e.key === 'Home') {
            e.preventDefault();
            state.satSwipeRatio = e.key === 'Home' ? 0 : Math.max(0, state.satSwipeRatio - step);
            applySatSwipeClip();
        } else if (e.key === 'ArrowRight' || e.key === 'End') {
            e.preventDefault();
            state.satSwipeRatio = e.key === 'End' ? 1 : Math.min(1, state.satSwipeRatio + step);
            applySatSwipeClip();
        }
    });
}

function _setSatOverlay(side, raster, compositeKey) {
    if (!mapaSat) return null;
    var existing = ficSatOverlayForSide(side);
    if (!raster) {
        if (existing) {
            ficHideSatOverlay(existing);
            existing.off('load');
            mapaSat.removeLayer(existing);
            ficSetSatOverlayRef(side, null);
        }
        return null;
    }
    var url = ficSatRasterImageUrl(raster);
    var bounds = normalizeLeafletCornerPairs(raster.visual && raster.visual.bounds);
    if (!leafletBoundsCornersValid(bounds)) {
        if (existing) {
            existing.off('load');
            mapaSat.removeLayer(existing);
            ficSetSatOverlayRef(side, null);
        }
        return null;
    }
    var boundsKey = JSON.stringify(bounds);
    var ck = compositeKey || '';
    if (existing && existing._ficRasterPath === url && existing._ficRasterBoundsKey === boundsKey
        && existing._ficSatCompositeKey === ck) {
        var opReuse = raster.visual.opacity != null ? raster.visual.opacity : 0.85;
        existing._ficTargetOpacity = opReuse;
        if (existing.setOpacity) existing.setOpacity(opReuse);
        ficScheduleRasterCuartelClips();
        return existing;
    }
    if (existing) {
        ficHideSatOverlay(existing);
        existing.off('load');
        mapaSat.removeLayer(existing);
        ficSetSatOverlayRef(side, null);
    }
    _ficClipRetryCount = 0;
    var llb = boundsLatLngBoundsFromCorners(bounds);
    if (!llb) return null;
    var imgClass = raster.visual.render_mode === 'smooth' ? '' : 'preview-raster';
    var opacity = raster.visual.opacity != null ? raster.visual.opacity : 0.85;
    var pane = side === 'left' ? 'ficSatRasterLeft' : 'ficSatRasterRight';
    var overlaySide = side;
    var initOpacity = overlaySide === 'right' ? 0 : opacity;
    var overlay = L.imageOverlay(url, llb, {
        opacity: initOpacity,
        className: imgClass,
        interactive: false,
        pane: pane,
    }).addTo(mapaSat);
    overlay._ficRasterPath = url;
    overlay._ficRasterBoundsKey = boundsKey;
    overlay._ficSatCompositeKey = ck;
    overlay._ficSatSide = side;
    overlay._ficTargetOpacity = opacity;
    function syncSatOverlayClips() {
        if (overlaySide === 'right') {
            if (!ficSatRightOverlayStillValid(overlay)) {
                ficHideSatOverlay(overlay);
                overlay.off('load');
                mapaSat.removeLayer(overlay);
                if (ficSatOverlayForSide('right') === overlay) ficSetSatOverlayRef('right', null);
                applySatSwipeClip();
                return;
            }
        }
        applySatSwipeClip();
    }
    overlay.on('load', syncSatOverlayClips);
    ficBindRasterOverlayRecovery(overlay, mapaSat);
    var el0 = overlay.getElement && overlay.getElement();
    if (el0 && overlaySide === 'right') {
        el0.style.visibility = 'hidden';
    }
    ficSetSatOverlayRef(side, overlay);
    ficSatDebug('setSatOverlay', { side: side, url: url, bounds: boundsKey });
    ficSatDebugSnapshot('_setSatOverlay');
    return overlay;
}

/** ``monthly``|``weekly`` del comparador ↔ ``month``|``week`` del gráfico Chart.js */
function ficSatViewModeToChartSeries(viewMode) {
    return viewMode === 'weekly' ? 'week' : 'month';
}
function ficSatChartSeriesToViewMode(series) {
    return series === 'week' ? 'weekly' : 'monthly';
}

function ficReadMapChromeInsetLeftPx() {
    try {
        var raw = getComputedStyle(document.documentElement).getPropertyValue('--fic-map-chrome-inset-left').trim();
        var n = parseInt(raw, 10);
        return isNaN(n) ? 0 : Math.max(0, n);
    } catch (e0) {
        return 0;
    }
}

/** Inset lateral acotado al ancho del mapa (evita split inválido en móvil cuando el panel cubre casi todo). */
function ficEffectiveMapChromeInsetPx(mapWidth) {
    var inset = ficReadMapChromeInsetLeftPx();
    if (!mapWidth || mapWidth <= 0) return inset;
    return Math.min(inset, Math.round(mapWidth * 0.82));
}

/**
 * Opciones de ``fitBounds`` del mapa principal con ráster (satélite o dron): mismo criterio asimétrico
 * que el comparador satelital (``mapaSat``), para centrar la huella respecto al panel lateral.
 */
function ficMainMapRasterFitBoundsOpts() {
    var insetPx = ficReadMapChromeInsetLeftPx();
    var m = 36;
    return {
        paddingTopLeft: L.point(Math.round(insetPx + m), m),
        // Con el gráfico abierto el mapa ya termina sobre él; cerrado, se reserva la barra de fechas.
        paddingBottomRight: L.point(m, satChartIsOpen() ? m : 120),
        maxZoom: FIC_RASTER_VIEW_MAX_ZOOM,
    };
}

/** Título flotante sobre el comparador (estilo GENIUS: capa + escala temporal). */
function updateSatMapTitle() {
    var el = document.getElementById('ficSatMapTitle');
    if (!el || !isSatSplitMode()) return;
    var strong = el.querySelector('strong');
    if (!strong) return;
    var band = satBand();
    strong.textContent = ficLayerName(band) + (state.satViewMode === 'weekly' ? ' · semana a semana' : ' · mes a mes');
}

/** SVG flecha anterior / siguiente para el paso de período. */
function ficSatPeriodStepArrowSvg(pointLeft) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2.2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('d', pointLeft ? 'M14 7l-5 5 5 5' : 'M10 7l5 5-5 5');
    svg.appendChild(path);
    return svg;
}

/** ¿Existe ráster dron del predio para ``periodKey`` y capa ``indexKey``? */
function predioHasDroneRasterForPeriod(wid, periodKey, indexKey) {
    if (!wid || !periodKey) return false;
    var ix = String(indexKey || 'ndvi').toLowerCase();
    if (ix === 'lidar') return predioHasLidarData(wid, periodKey);
    var dm = state.metadata.drone || currentMeta();
    var rk = (String(wid).toLowerCase() + '_' + String(periodKey) + '_' + ix).toLowerCase();
    return !!(dm.rasters && dm.rasters[rk]);
}

/** ¿Hay algún producto dron (índice, RGB, térmica o LiDAR) para este vuelo? */
function predioHasDroneFlightForPeriod(wid, periodKey) {
    if (!wid || !periodKey) return false;
    if (predioHasLidarData(wid, periodKey)) return true;
    var indices = ['ndvi', 'ndwi', 'ndci', 'rgb', 'thermal'];
    for (var fi = 0; fi < indices.length; fi++) {
        if (predioHasDroneRasterForPeriod(wid, periodKey, indices[fi])) return true;
    }
    return false;
}

function ficDronePeriodKeyFromPoint(p) {
    if (!p) return '';
    var pk = ficTrim(p.period_key || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(pk)) return pk.replace(/-/g, '');
    if (/^\d{8}$/.test(pk)) return pk;
    if (pk) return pk;
    var d = ficTrim(p.date || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d.replace(/-/g, '');
    if (/^\d{8}$/.test(d)) return d;
    return d;
}

/** ¿Hay datos dron del vuelo para la capa activa (índice, RGB, térmica o LiDAR)? */
function predioHasDroneLayerForPeriod(wid, periodKey, layerKind) {
    if (!wid || !periodKey) return false;
    var ix = String(layerKind || state.mapLayerKind || 'ndvi').toLowerCase();
    if (ix === 'lidar') return predioHasLidarData(wid, periodKey);
    return predioHasDroneRasterForPeriod(wid, periodKey, ix);
}

function ficDronePeriodKeysFromTimeseriesEntry(tsEntry, indexKey) {
    var seen = {};
    var keys = [];
    function addPk(pk, label) {
        pk = ficTrim(pk);
        if (!pk || seen[pk]) return;
        seen[pk] = true;
        keys.push({ period_key: pk, label: label || dronePeriodMetaLabel(pk) });
    }
    if (!tsEntry) return keys;
    var ix = String(indexKey || 'ndvi').toLowerCase();
    var series = ficChartSeriesForBand(tsEntry, ix, 'drone');
    (series && series.points ? series.points : []).forEach(function (p) {
        addPk(ficDronePeriodKeyFromPoint(p), p.label);
    });
    if (tsEntry.indices) {
        Object.keys(tsEntry.indices).forEach(function (k) {
            var slot = tsEntry.indices[k];
            (slot && slot.points ? slot.points : []).forEach(function (p) {
                addPk(ficDronePeriodKeyFromPoint(p), p.label);
            });
        });
    }
    return keys;
}

/** Fechas de vuelo visibles según cuartel/predio seleccionado (serie + metadata). */
function ficDronePeriodKeysForContext(wid) {
    if (!wid) return [];
    var seen = {};
    var out = [];
    function addItem(it) {
        if (!it || !it.period_key || seen[it.period_key]) return;
        seen[it.period_key] = true;
        out.push({
            period_key: it.period_key,
            label: ficFechaCorta(it.period_key) || it.label || dronePeriodMetaLabel(it.period_key)
        });
    }
    var tsEntry = ficTsEntryForSelection(wid);
    ['ndvi', 'ndwi'].forEach(function (ix) {
        ficDronePeriodKeysFromTimeseriesEntry(tsEntry, ix).forEach(addItem);
    });
    var base = ficTimeseriesForPredio(wid, 'drone');
    if (base && base.cuarteles) {
        var cids = ficDroneCuartelIdsForTimeseries(wid);
        cids.forEach(function (cid) {
            var cu = base.cuarteles[cid];
            if (!cu) return;
            ['ndvi', 'ndwi'].forEach(function (ix) {
                ficDronePeriodKeysFromTimeseriesEntry(cu, ix).forEach(addItem);
            });
        });
    }
    droneFlightPeriodKeysForPredio(wid).slice().reverse().forEach(function (pk) {
        addItem({ period_key: pk, label: dronePeriodMetaLabel(pk) });
    });
    out.sort(function (a, b) {
        return String(a.period_key).localeCompare(String(b.period_key));
    });
    return out.filter(function (it) {
        return predioHasDroneFlightForPeriod(wid, it.period_key);
    });
}

/** Mensaje claro cuando la capa o el vuelo no tienen datos dron. */
function ficDroneUnavailableMessage(layerKind, periodKey) {
    var name = ficLayerName(layerKind || state.mapLayerKind || 'ndvi');
    return periodKey
        ? name + ': sin datos en ' + dronePeriodMetaLabel(periodKey) + '. Prueba otra fecha.'
        : name + ': sin datos en este predio.';
}

function droneTemporalItems(layerKind) {
    var wid = state.selectedPredio;
    if (!wid) return [];
    var band = String(layerKind || state.mapLayerKind || 'ndvi').toLowerCase();
    var items = ficDronePeriodKeysForContext(wid);
    return items.filter(function (it) {
        return predioHasDroneLayerForPeriod(wid, it.period_key, band);
    });
}

function ensureDroneMapPeriodKey(layerKind) {
    if (state.selectedSource !== 'drone') return;
    var items = droneTemporalItems(layerKind);
    if (!items.length) {
        state.mapPeriodKey = state.selectedPredio
            ? findLatestPeriodKey(state.selectedPredio, layerKind || state.mapLayerKind)
            : null;
        return;
    }
    var keys = items.map(function (it) { return it.period_key; });
    if (state.mapPeriodKey && keys.indexOf(state.mapPeriodKey) >= 0) return;
    state.mapPeriodKey = items[items.length - 1].period_key;
}

function ficDroneMapPeriodAxisIndex(items, periodKey) {
    if (!items || !items.length || !periodKey) return -1;
    for (var i = 0; i < items.length; i++) {
        if (items[i].period_key === periodKey) return i;
    }
    return -1;
}

function applyDroneFlightPeriod(periodKey) {
    var pk = ficTrim(periodKey);
    if (!pk || pk === state.mapPeriodKey) return;
    state.mapPeriodKey = pk;
    state._lastMapFitContextKey = null;
    ensureDroneMapPeriodKey(state.mapLayerKind);
    updateMapLayerHint();
    ficRefreshMainMapOverlays({ forceFit: true });
    ficSyncBottomTimeseriesChrome();
    if (satChartIsOpen()) {
        if (!ficDroneTryRefreshMapPeriodLineOnly()) updateSatChartDock(true);
    }
}

function ficDroneTryRefreshMapPeriodLineOnly() {
    if (!ficSatMonthChart || !ficSatMonthChart._ficDroneDock) return false;
    var band = activeDroneChartBand();
    var sig = String(state.selectedPredio || '') + '|' + band + '|' + String(state.selectedCuartel || '');
    if (ficSatMonthChart._ficDroneDockSig !== sig) return false;
    var items = droneTemporalItems(band);
    var idx = ficDroneMapPeriodAxisIndex(items, state.mapPeriodKey);
    var pl = ficSatMonthChart.options.plugins && ficSatMonthChart.options.plugins.ficSatMapPeriodLine;
    if (!pl) return false;
    var next = idx >= 0 ? idx : null;
    if (pl.index === next) return true;
    pl.index = next;
    ficSatMonthChart.update('none');
    return true;
}

function buildDronePeriodToolbar() {
    var container = document.getElementById('ficSatPeriodPills');
    var floatWrap = document.getElementById('ficSatPeriodFloat');
    var toolbar = document.getElementById('ficSatPeriodToolbar');
    var stack = document.getElementById('ficSatBottomStack');
    if (!toolbar) return;
    if (container) {
        container.hidden = true;
        container.innerHTML = '';
    }
    if (state.selectedSource !== 'drone' || !state.selectedPredio || isSatSplitMode()) {
        toolbar.hidden = true;
        toolbar.innerHTML = '';
        return;
    }
    var layerForToolbar = state.mapLayerKind || 'ndvi';
    var items = droneTemporalItems(layerForToolbar);
    var layerHasPeriods = items.length > 0;
    if (!layerHasPeriods) items = droneTemporalItems();
    ensureDroneMapPeriodKey(layerHasPeriods ? layerForToolbar : undefined);
    if (!items.length) {
        toolbar.hidden = true;
        toolbar.innerHTML = '';
        if (floatWrap) floatWrap.hidden = true;
        if (stack) stack.hidden = true;
        return;
    }
    if (stack) stack.hidden = false;
    if (floatWrap) floatWrap.hidden = false;
    toolbar.hidden = false;
    toolbar.innerHTML = '';

    function currentIdx() {
        var i = ficDroneMapPeriodAxisIndex(items, state.mapPeriodKey);
        return i >= 0 ? i : items.length - 1;
    }
    function pctForIdx(i) {
        var n = items.length;
        if (n <= 1) return 50;
        return (i / (n - 1)) * 100;
    }

    var row = document.createElement('div');
    row.className = 'fic-sat-period-toolbar__row';
    var btnMinus = document.createElement('button');
    btnMinus.type = 'button';
    btnMinus.className = 'fic-sat-period-step';
    btnMinus.setAttribute('aria-label', 'Vuelo anterior');
    btnMinus.appendChild(ficSatPeriodStepArrowSvg(true));

    var wrap = document.createElement('div');
    wrap.className = 'fic-sat-period-custom-slider';
    var track = document.createElement('div');
    track.className = 'fic-sat-period-custom-slider__track';
    track.tabIndex = 0;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-label', 'Fecha de vuelo');
    var fill = document.createElement('div');
    fill.className = 'fic-sat-period-custom-slider__fill';
    var thumb = document.createElement('div');
    thumb.className = 'fic-sat-period-custom-slider__thumb';
    var thumbLabel = document.createElement('span');
    thumbLabel.className = 'fic-sat-period-custom-slider__thumb-label';
    thumb.appendChild(thumbLabel);
    track.appendChild(fill);
    track.appendChild(thumb);

    var btnPlus = document.createElement('button');
    btnPlus.type = 'button';
    btnPlus.className = 'fic-sat-period-step';
    btnPlus.setAttribute('aria-label', 'Vuelo siguiente');
    btnPlus.appendChild(ficSatPeriodStepArrowSvg(false));

    function syncUi() {
        var i = currentIdx();
        var pct = pctForIdx(i);
        thumb.style.left = pct + '%';
        fill.style.width = pct + '%';
        thumbLabel.textContent = items[i].label || dronePeriodMetaLabel(items[i].period_key);
        btnMinus.disabled = i <= 0;
        btnPlus.disabled = i >= items.length - 1;
        track.setAttribute('aria-valuenow', String(i));
        track.setAttribute('aria-valuetext', thumbLabel.textContent);
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', String(items.length - 1));
    }
    syncUi();

    function idxFromClientX(cx) {
        var r = track.getBoundingClientRect();
        var t = Math.max(0, Math.min(1, (cx - r.left) / Math.max(1, r.width)));
        var n = items.length;
        if (n <= 1) return 0;
        return Math.round(t * (n - 1));
    }

    var dragActive = false;
    function applyIndexPreview(i) {
        i = Math.max(0, Math.min(items.length - 1, i));
        var pct = pctForIdx(i);
        thumb.style.left = pct + '%';
        fill.style.width = pct + '%';
        thumbLabel.textContent = items[i].label || dronePeriodMetaLabel(items[i].period_key);
    }
    function applyIndexCommit(i) {
        i = Math.max(0, Math.min(items.length - 1, i));
        applyDroneFlightPeriod(items[i].period_key);
    }

    track.addEventListener('pointerdown', function (ev) {
        dragActive = true;
        try { track.setPointerCapture(ev.pointerId); } catch (eCap) { /* noop */ }
        applyIndexPreview(idxFromClientX(ev.clientX));
    });
    track.addEventListener('pointermove', function (ev) {
        if (!dragActive || !track.hasPointerCapture(ev.pointerId)) return;
        applyIndexPreview(idxFromClientX(ev.clientX));
    });
    function endDrag(ev) {
        if (!dragActive) return;
        dragActive = false;
        try { track.releasePointerCapture(ev.pointerId); } catch (eRel) { /* noop */ }
        applyIndexCommit(idxFromClientX(ev.clientX));
    }
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);

    track.addEventListener('keydown', function (ev) {
        var i = currentIdx();
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
            ev.preventDefault();
            if (i > 0) applyIndexCommit(i - 1);
        } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
            ev.preventDefault();
            if (i < items.length - 1) applyIndexCommit(i + 1);
        }
    });

    function step(delta) {
        var i = currentIdx() + delta;
        if (i < 0 || i >= items.length) return;
        applyIndexCommit(i);
    }
    btnMinus.addEventListener('click', function () { step(-1); });
    btnPlus.addEventListener('click', function () { step(1); });

    row.appendChild(btnMinus);
    row.appendChild(wrap);
    row.appendChild(btnPlus);
    wrap.appendChild(track);
    toolbar.appendChild(row);
}

function ficSyncBottomTimeseriesChrome() {
    var floatWrap = document.getElementById('ficSatPeriodFloat');
    var stack = document.getElementById('ficSatBottomStack');
    var toggle = document.getElementById('ficSatChartToggle');
    if (!floatWrap || !stack) return;

    var isDroneMain = state.selectedSource === 'drone' && !!state.selectedPredio && !isSatSplitMode();
    if (isDroneMain) {
        buildDronePeriodToolbar();
        var tbD = document.getElementById('ficSatPeriodToolbar');
        var hasD = tbD && !tbD.hidden && tbD.querySelector('.fic-sat-period-custom-slider');
        floatWrap.hidden = !hasD;
        stack.hidden = !hasD;
        if (toggle) {
            toggle.hidden = !hasD;
            toggle.style.display = hasD ? '' : 'none';
        }
        return;
    }

    if (!isSatSplitMode()) {
        floatWrap.hidden = true;
        stack.hidden = true;
        if (toggle) {
            toggle.hidden = true;
            toggle.style.display = 'none';
        }
        return;
    }

    var tb = document.getElementById('ficSatPeriodToolbar');
    var has = tb && !tb.hidden && tb.querySelector('.fic-sat-period-custom-slider');
    floatWrap.hidden = !has;
    stack.hidden = !has;
    if (toggle) {
        toggle.hidden = !has;
        toggle.style.display = has ? '' : 'none';
    }
}

function buildSatPeriodPills() {
    var container = document.getElementById('ficSatPeriodPills');
    var floatWrap = document.getElementById('ficSatPeriodFloat');
    var toolbar = document.getElementById('ficSatPeriodToolbar');
    var stack = document.getElementById('ficSatBottomStack');
    if (!container) return;
    ensureSatLeftDefaults();
    var sm = getSatMeta();
    var viewMode = state.satViewMode || 'monthly';
    var vm = (sm.view_modes || {})[viewMode] || {};

    var items = [];
    if (viewMode === 'monthly') {
        items = satTemporalItemsWithRaster('monthly', satBand(), state.selectedPredio);
        if (!items.length) items = (vm.months || []).slice();
    } else if (viewMode === 'weekly') {
        items = satTemporalItemsWithRaster('weekly', satBand(), state.selectedPredio);
        if (!items.length) items = (vm.weeks || []).slice();
    }

    var monthLong = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

    function hideChrome() {
        container.hidden = true;
        container.innerHTML = '';
        if (toolbar) {
            toolbar.hidden = true;
            toolbar.innerHTML = '';
        }
        if (floatWrap) floatWrap.hidden = true;
        if (stack) stack.hidden = true;
    }

    if (!items.length) {
        hideChrome();
        if (satChartIsOpen()) satChartSetOpen(false);
        updateSatChartDock();
        ficSyncSatPlotChromeVisibility();
        ficSyncColorbarBottomOffset();
        return;
    }

    if (stack) stack.hidden = false;
    if (floatWrap) floatWrap.hidden = false;
    container.hidden = true;
    container.innerHTML = '';

    if (toolbar) {
        if (viewMode === 'monthly' || viewMode === 'weekly') {
            var activeRaw = satCurrentPillValue(viewMode);
            var idx0 = items.indexOf(activeRaw);
            if (idx0 < 0) {
                if (viewMode === 'monthly') state.satLeftMonth = items[0];
                else state.satLeftWeek = items[0];
            }
            toolbar.hidden = false;
            toolbar.innerHTML = '';

            function formatThumb(v) {
                if (viewMode === 'weekly') {
                    return 'Sem. ' + String(v).padStart(2, '0');
                }
                var mo = monthLong[(Number(v) - 1 + 12) % 12] || String(v);
                return mo.charAt(0).toUpperCase() + mo.slice(1);
            }

            function currentIdx() {
                var a = satCurrentPillValue(viewMode);
                var i = items.indexOf(a);
                return i >= 0 ? i : 0;
            }

            function pctForIdx(i) {
                var n = items.length;
                if (n <= 1) return 50;
                return (i / (n - 1)) * 100;
            }

            var row = document.createElement('div');
            row.className = 'fic-sat-period-toolbar__row';
            var btnMinus = document.createElement('button');
            btnMinus.type = 'button';
            btnMinus.className = 'fic-sat-period-step';
            btnMinus.setAttribute('aria-label', 'Período anterior');
            btnMinus.appendChild(ficSatPeriodStepArrowSvg(true));

            var wrap = document.createElement('div');
            wrap.className = 'fic-sat-period-custom-slider';
            var track = document.createElement('div');
            track.className = 'fic-sat-period-custom-slider__track';
            track.tabIndex = 0;
            track.setAttribute('role', 'slider');
            track.setAttribute('aria-label', viewMode === 'monthly' ? 'Mes en el comparador' : 'Semana ISO en el comparador');
            var fill = document.createElement('div');
            fill.className = 'fic-sat-period-custom-slider__fill';
            var thumb = document.createElement('div');
            thumb.className = 'fic-sat-period-custom-slider__thumb';
            var thumbLabel = document.createElement('span');
            thumbLabel.className = 'fic-sat-period-custom-slider__thumb-label';
            thumb.appendChild(thumbLabel);
            track.appendChild(fill);
            track.appendChild(thumb);

            var btnPlus = document.createElement('button');
            btnPlus.type = 'button';
            btnPlus.className = 'fic-sat-period-step';
            btnPlus.setAttribute('aria-label', 'Período siguiente');
            btnPlus.appendChild(ficSatPeriodStepArrowSvg(false));

            function syncUiFromState() {
                var i = currentIdx();
                var pct = pctForIdx(i);
                thumb.style.left = pct + '%';
                fill.style.width = pct + '%';
                var v = items[i];
                thumbLabel.textContent = formatThumb(v);
                btnMinus.disabled = i <= 0;
                btnPlus.disabled = i >= items.length - 1;
                track.setAttribute('aria-valuenow', String(v));
                track.setAttribute('aria-valuetext', thumbLabel.textContent);
                track.setAttribute('aria-valuemin', String(items[0]));
                track.setAttribute('aria-valuemax', String(items[items.length - 1]));
            }
            syncUiFromState();

            function idxFromClientX(cx) {
                var r = track.getBoundingClientRect();
                var t = Math.max(0, Math.min(1, (cx - r.left) / Math.max(1, r.width)));
                var n = items.length;
                if (n <= 1) return 0;
                return Math.round(t * (n - 1));
            }

            var dragActive = false;
            var previewIdx = currentIdx();

            function applyIndexPreview(i) {
                i = Math.max(0, Math.min(items.length - 1, i));
                previewIdx = i;
                var pct = pctForIdx(i);
                thumb.style.left = pct + '%';
                fill.style.width = pct + '%';
                thumbLabel.textContent = formatThumb(items[i]);
            }

            function applyIndexCommit(i) {
                i = Math.max(0, Math.min(items.length - 1, i));
                previewIdx = i;
                if (viewMode === 'monthly') state.satLeftMonth = items[i];
                else state.satLeftWeek = items[i];
                if (state._satAutoPill) state._satAutoPill[viewMode] = null;
                syncUiFromState();
                ficUpdateSatCompareOverlays({ force: true });
            }

            track.addEventListener('pointerdown', function (ev) {
                dragActive = true;
                try { track.setPointerCapture(ev.pointerId); } catch (eCap) { /* noop */ }
                applyIndexPreview(idxFromClientX(ev.clientX));
            });
            track.addEventListener('pointermove', function (ev) {
                if (!dragActive || !track.hasPointerCapture(ev.pointerId)) return;
                applyIndexPreview(idxFromClientX(ev.clientX));
            });
            function endDrag(ev) {
                if (!dragActive) return;
                dragActive = false;
                try { track.releasePointerCapture(ev.pointerId); } catch (eRel) { /* noop */ }
                applyIndexCommit(idxFromClientX(ev.clientX));
            }
            track.addEventListener('pointerup', endDrag);
            track.addEventListener('pointercancel', endDrag);
            track.addEventListener('lostpointercapture', function () {
                if (dragActive) {
                    dragActive = false;
                    applyIndexCommit(previewIdx);
                }
            });

            track.addEventListener('keydown', function (ev) {
                if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
                    ev.preventDefault();
                    applyIndexCommit(currentIdx() - 1);
                } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
                    ev.preventDefault();
                    applyIndexCommit(currentIdx() + 1);
                } else if (ev.key === 'Home') {
                    ev.preventDefault();
                    applyIndexCommit(0);
                } else if (ev.key === 'End') {
                    ev.preventDefault();
                    applyIndexCommit(items.length - 1);
                }
            });

            function step(delta) {
                var i = currentIdx() + delta;
                if (i < 0 || i >= items.length) return;
                if (viewMode === 'monthly') state.satLeftMonth = items[i];
                else state.satLeftWeek = items[i];
                if (state._satAutoPill) state._satAutoPill[viewMode] = null;
                updateSatSplitOverlays();
            }
            btnMinus.addEventListener('click', function () { step(-1); });
            btnPlus.addEventListener('click', function () { step(1); });

            row.appendChild(btnMinus);
            row.appendChild(wrap);
            row.appendChild(btnPlus);
            wrap.appendChild(track);
            toolbar.appendChild(row);
        } else {
            toolbar.hidden = true;
            toolbar.innerHTML = '';
        }
    }

    ficSyncBottomTimeseriesChrome();
    requestAnimationFrame(function () {
        requestAnimationFrame(function () {
            ficSyncColorbarBottomOffset();
        });
    });
}
/** Años en subtítulos a cada lado del mapa comparativo (histórico vs actual). */
function syncSatCompareYearSubtitles() {
    var wrap = document.getElementById('ficSatCompareYrs');
    var leftEl = document.getElementById('ficSatSideYearLeft');
    var rightEl = document.getElementById('ficSatSideYearRight');
    if (!wrap || !leftEl || !rightEl) return;
    if (!isSatSplitMode()) {
        wrap.hidden = true;
        return;
    }
    wrap.hidden = false;
    var sm = getSatMeta();
    var hy = sm.historic_years;
    var leftYear = '';
    if (hy && hy.length) {
        leftYear = hy.length === 1 ? String(hy[0]) : String(hy[0]) + '–' + String(hy[hy.length - 1]);
    } else {
        leftYear = '—';
    }
    var rightYear = sm.current_year != null ? String(sm.current_year) : '—';
    leftEl.textContent = '';
    rightEl.textContent = '';
    var kL = document.createElement('span');
    kL.className = 'fic-sat-compare-yrs__k';
    kL.textContent = 'Lo habitual';
    var vL = document.createElement('span');
    vL.className = 'fic-sat-compare-yrs__v';
    vL.textContent = leftYear;
    leftEl.appendChild(kL);
    leftEl.appendChild(vL);
    var kR = document.createElement('span');
    kR.className = 'fic-sat-compare-yrs__k';
    kR.textContent = 'Este año';
    var vR = document.createElement('span');
    vR.className = 'fic-sat-compare-yrs__v';
    vR.textContent = rightYear;
    rightEl.appendChild(kR);
    rightEl.appendChild(vR);
    ficSyncSatRightNoDataNote();
    ficSyncSatCompareYearLabelVisibility();
}

/** Aviso bajo «Estado actual» cuando el período elegido no tiene imagen válida en el año en curso. */
function ficSyncSatRightNoDataNote() {
    var rightEl = document.getElementById('ficSatSideYearRight');
    if (!rightEl) return;
    var note = rightEl.querySelector('.fic-sat-compare-yrs__note');
    if (!note) {
        note = document.createElement('span');
        note.className = 'fic-sat-compare-yrs__note';
        rightEl.appendChild(note);
    }
    var predio = state.selectedPredio;
    var viewMode = state.satViewMode || 'monthly';
    var pill = satCurrentPillValue(viewMode);
    if (!isSatSplitMode() || !predio || pill == null
        || ficSatResolveRightRaster(predio, viewMode, pill, satBand())) {
        note.hidden = true;
        note.textContent = '';
        return;
    }
    note.textContent = ficSatPillBeyondLastComplete(viewMode, pill)
        ? 'Aún sin datos'
        : 'Sin imagen por nubes';
    note.hidden = false;
}

/** Oculta el bloque completo del lado que queda tapado al mover el divisor. */
function ficSyncSatCompareYearLabelVisibility() {
    var leftEl = document.getElementById('ficSatSideYearLeft');
    var rightEl = document.getElementById('ficSatSideYearRight');
    if (!leftEl || !rightEl) return;
    var ratio = state.satSwipeRatio;
    if (ratio == null || !isFinite(ratio)) ratio = 0.5;
    ratio = Math.min(1, Math.max(0, ratio));
    leftEl.classList.toggle('fic-sat-compare-yrs__side--hidden', ratio < 0.12);
    rightEl.classList.toggle('fic-sat-compare-yrs__side--hidden', ratio > 0.88);
}

function updateSatSplitOverlays() {
    if (isSatSplitMode()) syncSatCompareYearSubtitles();
    else {
        var yw = document.getElementById('ficSatCompareYrs');
        if (yw) yw.hidden = true;
    }
    if (!mapaSat) return;
    ensureSatLeftDefaults();
    var viewMode = state.satViewMode || 'monthly';
    clampSatPillToViewModeItems(viewMode);
    var predio = state.selectedPredio;
    var band = satBand();
    ensureSatMapPeriodHasRaster();
    var sm = getSatMeta();
    var overlaySig = String(predio || '') + '|' + String(viewMode || '') + '|' + String(band || '')
        + '|' + String(state.satLeftMonth || '') + '|' + String(state.satLeftWeek || '')
        + '|' + String(state.selectedCuartel || '');
    var fitCtx = ficSatMapFitContextKey();
    var skipSatFit = state._satMapFitSig != null && state._satMapFitSig === fitCtx;

    var leftCK = satCompositeKeyForSide('left', viewMode);
    var leftRaster = predio ? satFindRaster(predio, leftCK, band) : null;
    _setSatOverlay('left', leftRaster, leftCK);

    var pill = satCurrentPillValue(viewMode);
    var rightCK = satCompositeKeyForSide('right', viewMode);
    var rightRaster = ficSatResolveRightRaster(predio, viewMode, pill, band);
    _setSatOverlay('right', rightRaster, rightCK);
    ficSyncSatRightNoDataNote();
    _ficSatOverlaySig = ficSatOverlayUpdateSig(viewMode, predio, band, pill);
    state._satOverlaySig = overlaySig;

    if (predio && (leftCK || rightCK)) {
        state.mapPeriodKey = rightRaster ? rightCK : (leftRaster ? leftCK : state.mapPeriodKey);
    }

    var fitRaster = leftRaster || rightRaster;
    var needsFit = !!(fitRaster && fitRaster.visual && fitRaster.visual.bounds);
    if (needsFit) {
        var bounds = ficBoundsCornersForSelection(normalizeLeafletCornerPairs(fitRaster.visual.bounds));
        needsFit = !skipSatFit && leafletBoundsCornersValid(bounds);
    } else {
        bounds = null;
    }

    function finishSatOverlayPaint() {
        applySatSwipeClip();
        ficSatDebugSnapshot('finishSatOverlayPaint');
    }

    if (needsFit) {
        mapaSat.once('moveend', finishSatOverlayPaint);
        mapaSat.fitBounds(bounds, Object.assign({ animate: false }, ficMainMapRasterFitBoundsOpts()));
        state._satMapFitSig = fitCtx;
        setTimeout(finishSatOverlayPaint, 180);
    } else {
        finishSatOverlayPaint();
    }

    buildSatPeriodPills();
    updateSatChartDock();
    updateSatMapTitle();
    ficApplyColorbar(getSatMeta(), satBand());
    ficUpdateIndexDescription();
    renderAOI();
}

/** Actualiza el mode bar (pills Mensual/Semanal). */
function syncSatModeBar() {
    var mode = state.satViewMode || 'monthly';
    document.querySelectorAll('.fic-sat-mode-pill').forEach(function (btn) {
        btn.classList.toggle('fic-sat-mode-pill--active', btn.dataset.satmode === mode);
    });
}

/** Bind una sola vez los clicks de los pills de modo satélite. */
var _satModePillsBound = false;
function bindSatModeBarPills() {
    if (_satModePillsBound) return;
    _satModePillsBound = true;
    document.querySelectorAll('.fic-sat-mode-pill').forEach(function (btn) {
        btn.addEventListener('click', function () {
            state.satViewMode = btn.dataset.satmode || 'monthly';
            state.satChartSeries = ficSatViewModeToChartSeries(state.satViewMode);
            try { localStorage.setItem(LS_SAT_CHART_SERIES, state.satChartSeries); } catch (e0) { /* noop */ }
            syncSatModeBar();
            ficUpdateSatChartToggleAriaControls();
            updateSatSplitOverlays();
            if (satChartIsOpen()) updateSatChartDock(true);
        });
    });
}

// ============================================================
// Gráfico semanal del side-by-side (Chart.js)
// ============================================================

var ficSatChart = null;
var ficSatMonthChart = null;
var _satChartBindings = false;
var LS_SAT_CHART_OPEN = 'fic_sat_chart_open';
var LS_SAT_CHART_BAND = 'fic_sat_chart_band';
var LS_DRONE_CHART_BAND = 'fic_drone_chart_band';
var LS_SAT_CHART_SERIES = 'fic_sat_chart_series';

/** Etiquetas cortas de mes (alineado al pipeline Python). */
var MONTH_CHART_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Índice en ``items`` del período del mapa (mes ISO o semana), o -1. */
function ficSatMapPeriodAxisIndex(items, rawVal) {
    if (!items || !items.length || rawVal == null) return -1;
    var v = Number(rawVal);
    var vs = String(rawVal).trim();
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it === rawVal) return i;
        if (Number(it) === v && !isNaN(v)) return i;
        if (String(it) === vs) return i;
    }
    return -1;
}

/** Línea vertical en el gráfico = período mostrado en el mapa comparativo. */
var ficSatMapPeriodLinePlugin = {
    id: 'ficSatMapPeriodLine',
    afterDatasetsDraw: function (chart) {
        var cfg = chart.options.plugins && chart.options.plugins.ficSatMapPeriodLine;
        if (!cfg || cfg.index == null || cfg.index < 0) return;
        var n = chart.data.labels ? chart.data.labels.length : 0;
        if (!n || cfg.index >= n) return;
        var x = null;
        for (var d = chart.data.datasets.length - 1; d >= 0; d--) {
            var meta = chart.getDatasetMeta(d);
            if (!meta || meta.hidden || !meta.data) continue;
            var el = meta.data[cfg.index];
            if (el && typeof el.x === 'number' && isFinite(el.x)) {
                x = el.x;
                break;
            }
        }
        if (x == null) {
            try {
                var xs = chart.scales.x;
                if (xs && typeof xs.getPixelForTick === 'function') {
                    x = xs.getPixelForTick(cfg.index);
                }
            } catch (e0) { /* noop */ }
        }
        if (x == null || !isFinite(x)) return;
        var top = chart.chartArea.top;
        var bot = chart.chartArea.bottom;
        var ctx = chart.ctx;
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = (cfg && cfg.strokeStyle) || 'rgba(29, 107, 74, 0.92)';
        ctx.lineWidth = (cfg && cfg.lineWidth != null) ? cfg.lineWidth : 2;
        ctx.setLineDash((cfg && cfg.dash) || [5, 4]);
        ctx.moveTo(x, top);
        ctx.lineTo(x, bot);
        ctx.stroke();
        ctx.restore();
    },
};

function satChartSeriesMode() {
    return state.satChartSeries === 'month' ? 'month' : 'week';
}

/** Firma de datos del dock del gráfico (predio + cuartel + banda + serie temporal). */
function ficSatDockSig(predio, band, seriesMode) {
    return String(predio || '') + '|' + String(state.selectedCuartel || '') + '|' + String(band || '') + '|' + String(seriesMode || '');
}

/**
 * Si el chart ya corresponde al mismo predio/banda/serie, solo mueve la línea del período del mapa.
 * Evita destroy+recreate al cambiar mes/semana en el slider.
 */
function ficSatTryRefreshMapPeriodLineOnly(predio, band, seriesMode) {
    var ts = ficTsEntryForSelection(predio);
    var series = ts && ts[band];
    var sig = ficSatDockSig(predio, band, seriesMode);
    if (seriesMode === 'week') {
        if (!ficSatChart || ficSatChart._ficSatDockSig !== sig) return false;
        var weeks = series && series.weeks ? series.weeks : Array.from({ length: 52 }, function (_, i) { return i + 1; });
        var mapLineWeek = isSatSplitMode() ? ficSatMapPeriodAxisIndex(weeks, state.satLeftWeek) : -1;
        var pl = ficSatChart.options.plugins && ficSatChart.options.plugins.ficSatMapPeriodLine;
        if (!pl) return false;
        var nextIdx = mapLineWeek >= 0 ? mapLineWeek : null;
        if (pl.index === nextIdx) return true;
        pl.index = nextIdx;
        ficSatChart.update('none');
        return true;
    }
    if (seriesMode === 'month') {
        if (!ficSatMonthChart || ficSatMonthChart._ficSatDockSig !== sig) return false;
        var months = series && series.months ? series.months : Array.from({ length: 12 }, function (_, i) { return i + 1; });
        var mapLineMonth = isSatSplitMode() ? ficSatMapPeriodAxisIndex(months, state.satLeftMonth) : -1;
        var plM = ficSatMonthChart.options.plugins && ficSatMonthChart.options.plugins.ficSatMapPeriodLine;
        if (!plM) return false;
        var nextIdxM = mapLineMonth >= 0 ? mapLineMonth : null;
        if (plM.index === nextIdxM) return true;
        plM.index = nextIdxM;
        ficSatMonthChart.update('none');
        return true;
    }
    return false;
}

function ficUpdateSatChartToggleAriaControls() {
    var toggle = document.getElementById('ficSatChartToggle');
    if (!toggle) return;
    var lid = satChartSeriesMode() === 'month' ? 'ficSatChartCanvasMonthWrap' : 'ficSatChartCanvasWeekWrap';
    toggle.setAttribute('aria-controls', lid);
}

function satChartIsOpen() {
    try { return localStorage.getItem(LS_SAT_CHART_OPEN) === '1'; }
    catch (e) { return false; }
}
function satChartSetOpen(open) {
    try {
        if (open) localStorage.setItem(LS_SAT_CHART_OPEN, '1');
        else localStorage.removeItem(LS_SAT_CHART_OPEN);
    } catch (e) {}
}

/** Periodo flotante: visible si hay toolbar con slider (compartido con el stack inferior). */
function ficSyncSatPlotChromeVisibility() {
    ficSyncBottomTimeseriesChrome();
}

function ficTimeseriesForPredio(predio, sourceKey) {
    var src = sourceKey || state.selectedSource || 'sentinel2';
    var ds = normalizeSourcePayload(state.datasets[src] || {});
    var wls = ds.predios || ds.wetlands || {};
    return wls[String(predio || '').toLowerCase()] || null;
}

/** 9 índices Sentinel-2 operativos (único conjunto en mapa, gráfico y series). */
var FIC_SAT_OPERATIVE_BANDS = [
    'NDVI', 'NDMI', 'MNDWI', 'EVI', 'MSAVI', 'GNDVI', 'MCARI', 'PSRI', 'REDEDGE_POSITION'
];
var FIC_S1_OPERATIVE_BANDS = ['RVI', 'VV_DB', 'VH_DB', 'SSM'];

function ficSatOperativeBandList() {
    if (state.selectedSource === 'sentinel1') return FIC_S1_OPERATIVE_BANDS;
    return FIC_SAT_OPERATIVE_BANDS;
}

/** ¿Valor en rango físico razonable para publicar en UI? */
function ficSatBandValueInRange(bandKey, value) {
    if (value == null || !isFinite(Number(value))) return false;
    var v = Number(value);
    var b = String(bandKey || '').toUpperCase();
    if (b === 'VV_DB' || b === 'VH_DB') return v >= -40 && v <= 15;
    if (b === 'RVI' || b === 'SSM') return v >= -0.05 && v <= 5;
    if (b === 'REDEDGE_POSITION') return v >= 680 && v <= 760;
    if (b === 'CLEAR_PIXEL_COUNT') return v >= 0;
    return v >= -2.5 && v <= 2.5;
}

function ficSatSeriesHasUsableValues(bandKey, series) {
    if (!series) return false;
    var arrs = [
        series.historical_median,
        series.historical_median_by_month,
        series.historical_p25,
        series.historical_p75,
        series.current_year && series.current_year.values_by_week,
        series.current_year && series.current_year.values_by_month
    ];
    for (var ai = 0; ai < arrs.length; ai++) {
        var arr = arrs[ai];
        if (!arr || !arr.length) continue;
        for (var i = 0; i < arr.length; i++) {
            if (ficSatBandValueInRange(bandKey, arr[i])) return true;
        }
    }
    return false;
}

/** ¿Hay al menos un valor usable en la serie del predio (o en algún predio si no hay selección)? */
function ficSatBandHasUsableData(bandKey, predio) {
    var band = String(bandKey || '').toUpperCase();
    var wid = predio || state.selectedPredio;
    if (!wid) {
        var src = state.selectedSource || 'sentinel2';
        var ds = normalizeSourcePayload(state.datasets[src] || {});
        var wls = ds.predios || ds.wetlands || {};
        return Object.keys(wls).some(function (p) {
            return ficSatBandHasUsableData(band, p);
        });
    }
    var base = ficTimeseriesForPredio(wid, state.selectedSource);
    if (!base) return false;
    var series = base[band] || base[band.toLowerCase()];
    return ficSatSeriesHasUsableValues(band, series);
}

function ficSatOperativeIndices(indices) {
    var src = indices || {};
    var out = {};
    ficSatOperativeBandList().forEach(function (band) {
        var meta = src[band] || src[band.toLowerCase()];
        if (!meta || !ficSatBandHasUsableData(band)) return;
        out[band] = meta;
    });
    return out;
}

function satChartBandList() {
    var sm = getSatMeta();
    var keys = Object.keys(ficSatOperativeIndices(sm.indices || {}));
    return keys.filter(function (b) { return String(b).toUpperCase() !== 'CLEAR_PIXEL_COUNT'; });
}

/** Índices con serie temporal en dron (excluye RGB, térmica, LiDAR). */
function droneChartBandList() {
    var dm = state.metadata.drone || {};
    var ix = dm.indices || {};
    var prefer = ['ndvi', 'ndwi'];
    var keys = Object.keys(ix).filter(function (k) {
        var low = String(k).toLowerCase();
        var meta = ix[k] || {};
        if (meta.visual_only) return false;
        if (low === 'lidar' || low === 'rgb' || low === 'thermal') return false;
        return true;
    });
    keys.sort(function (a, b) {
        var ia = prefer.indexOf(String(a).toLowerCase());
        var ib = prefer.indexOf(String(b).toLowerCase());
        if (ia < 0) ia = 99;
        if (ib < 0) ib = 99;
        return ia - ib || String(a).localeCompare(String(b));
    });
    return keys.map(function (k) { return String(k).toLowerCase(); });
}

function chartBandOptionLabel(bandKey) {
    return ficLayerName(bandKey);
}

function activeDroneChartBand() {
    var bands = droneChartBandList();
    var mapKind = String(state.mapLayerKind || '').toLowerCase();
    if (bands.indexOf(mapKind) >= 0) return mapKind;
    return bands[0] || 'ndvi';
}

function satChartBand() {
    return satBand();
}


function bindSatChartControls() {
    if (_satChartBindings) return;
    _satChartBindings = true;

    try {
        var lsSer = localStorage.getItem(LS_SAT_CHART_SERIES);
        if (lsSer === 'week' || lsSer === 'month') {
            state.satChartSeries = lsSer;
            state.satViewMode = ficSatChartSeriesToViewMode(lsSer);
        } else {
            state.satChartSeries = ficSatViewModeToChartSeries(state.satViewMode || 'monthly');
        }
    } catch (e) {
        state.satChartSeries = ficSatViewModeToChartSeries(state.satViewMode || 'monthly');
    }
    syncSatModeBar();
    ficUpdateSatChartToggleAriaControls();

    var toggle = document.getElementById('ficSatChartToggle');
    if (toggle) {
        toggle.addEventListener('click', function () {
            var nowOpen = !satChartIsOpen();
            satChartSetOpen(nowOpen);
            updateSatChartDock();
        });
    }
}

/** Línea de este año de cada cuartel, solo al mirar todo el predio. */
function ficSatCuartelYearLines(predio, band, mode, axis) {
    if (state.selectedCuartel) return [];
    var base = ficTimeseriesForPredio(predio, state.selectedSource);
    var ids = base && base.cuarteles ? cuartelesForPredio(predio) : [];
    if (ids.length < 2) return [];
    var out = [];
    ids.forEach(function (cid, i) {
        var cu = base.cuarteles[cid];
        var series = cu && (cu[band] || cu[String(band).toUpperCase()]);
        var vals = series && series.current_year
            ? (mode === 'month' ? series.current_year.values_by_month : series.current_year.values_by_week)
            : null;
        if (!vals) return;
        var data = axis.map(function (_, idx) {
            var v = vals[idx];
            return v != null && isFinite(Number(v)) ? Number(v) : null;
        });
        if (!data.some(function (v) { return v != null; })) return;
        out.push({
            label: cuartelDisplayLabel(cid),
            data: data,
            borderColor: ficDroneChartColor(i, ids.length),
            backgroundColor: ficDroneChartColor(i, ids.length),
            borderWidth: ids.length > 8 ? 1.5 : 1.8,
            pointRadius: 0,
            pointHoverRadius: 4,
            fill: false,
            spanGaps: false,
            tension: 0.2,
            ficCuartel: true,
        });
    });
    return out;
}

function ficSatLegendFilter(item, datasets) {
    if (item.text === 'P25 histórico') return false;
    if (datasets.length <= 12) return true;
    return !datasets[item.datasetIndex] || !datasets[item.datasetIndex].ficCuartel;
}

function renderSatChartCanvas() {
    var canvas = document.getElementById('ficSatChartCanvas');
    if (!canvas || typeof Chart === 'undefined') return;

    var predio = state.selectedPredio;
    var ts = ficTsEntryForSelection(predio);
    var band = satChartBand();
    var series = ts && ts[band];
    var weeks = series && series.weeks ? series.weeks : Array.from({ length: 52 }, function (_, i) { return i + 1; });
    var p25 = series ? series.historical_p25 : weeks.map(function () { return null; });
    var p75 = series ? series.historical_p75 : weeks.map(function () { return null; });
    var med = series ? series.historical_median : weeks.map(function () { return null; });
    var curYear = (series && series.current_year && series.current_year.year) || getSatMeta().current_year;
    var curVals = series && series.current_year ? series.current_year.values_by_week : weeks.map(function () { return null; });

    if (ficSatChart) { ficSatChart.destroy(); ficSatChart = null; }

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var labels = weeks.map(function (w) { return 'S' + String(w).padStart(2, '0'); });
    var cuLinesWeek = ficSatCuartelYearLines(predio, band, 'week', weeks);

    var mapLineWeek = isSatSplitMode() ? ficSatMapPeriodAxisIndex(weeks, state.satLeftWeek) : -1;

    ficSatChart = new Chart(ctx, {
        type: 'line',
        plugins: [ficSatMapPeriodLinePlugin],
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'P25 histórico',
                    data: p25,
                    borderColor: 'rgba(29,107,74,0.0)',
                    backgroundColor: 'rgba(29,107,74,0.18)',
                    pointRadius: 0,
                    fill: '+1',
                    spanGaps: true,
                    tension: 0.25,
                },
                {
                    label: 'Rango habitual',
                    data: p75,
                    borderColor: 'rgba(29,107,74,0.0)',
                    backgroundColor: 'rgba(29,107,74,0.18)',
                    pointRadius: 0,
                    fill: false,
                    spanGaps: true,
                    tension: 0.25,
                },
                {
                    label: 'Lo habitual',
                    data: med,
                    borderColor: 'rgba(29,107,74,0.92)',
                    backgroundColor: 'rgba(29,107,74,0.92)',
                    borderWidth: 2,
                    pointRadius: 0,
                    fill: false,
                    spanGaps: true,
                    tension: 0.25,
                },
                {
                    label: cuLinesWeek.length ? 'Todo el predio' : (curYear ? ('Año ' + curYear) : 'Año actual'),
                    data: curVals,
                    borderColor: 'rgba(196, 80, 53, 1)',
                    backgroundColor: 'rgba(196, 80, 53, 1)',
                    borderWidth: 2.6,
                    pointRadius: 2.5,
                    pointHoverRadius: 4,
                    fill: false,
                    spanGaps: false,
                    tension: 0.2,
                },
            ].concat(cuLinesWeek),
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 320 },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    position: 'top', align: 'end',
                    labels: {
                        filter: function (item, data) { return ficSatLegendFilter(item, data.datasets); },
                        boxWidth: 12, boxHeight: 8, font: { size: 11 },
                    },
                },
                tooltip: {
                    callbacks: {
                        label: function (item) {
                            var v = item.parsed.y;
                            if (v == null || !isFinite(v)) return item.dataset.label + ': —';
                            return item.dataset.label + ': ' + v.toFixed(3);
                        },
                    },
                },
                ficSatMapPeriodLine: {
                    index: mapLineWeek >= 0 ? mapLineWeek : null,
                    strokeStyle: 'rgba(29, 107, 74, 0.92)',
                    lineWidth: 2,
                    dash: [5, 4],
                },
            },
            scales: {
                x: {
                    title: { display: true, text: 'Semana del año', font: { size: 10 } },
                    ticks: { autoSkip: true, maxTicksLimit: 14, font: { size: 10 } },
                    grid: { display: false },
                },
                y: {
                    title: { display: true, text: ficLayerName(band), font: { size: 10 } },
                    ticks: { font: { size: 10 } },
                    grid: { color: 'rgba(0,0,0,0.05)' },
                },
            },
        },
    });
    ficSatChart._ficSatDockSig = ficSatDockSig(predio, band, 'week');
}

function renderSatMonthChartCanvas() {
    var canvas = document.getElementById('ficSatChartMonthCanvas');
    if (!canvas || typeof Chart === 'undefined') return;

    var predio = state.selectedPredio;
    var ts = ficTsEntryForSelection(predio);
    var band = satChartBand();
    var series = ts && ts[band];
    var months = series && series.months ? series.months : Array.from({ length: 12 }, function (_, i) { return i + 1; });
    var p25 = series && series.historical_p25_by_month ? series.historical_p25_by_month : months.map(function () { return null; });
    var p75 = series && series.historical_p75_by_month ? series.historical_p75_by_month : months.map(function () { return null; });
    var med = series && series.historical_median_by_month ? series.historical_median_by_month : months.map(function () { return null; });
    var curYear = (series && series.current_year && series.current_year.year) || getSatMeta().current_year;
    var curVals = series && series.current_year && series.current_year.values_by_month
        ? series.current_year.values_by_month
        : months.map(function () { return null; });

    if (ficSatMonthChart) { ficSatMonthChart.destroy(); ficSatMonthChart = null; }

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var labels = months.map(function (mo, i) {
        var m = Number(mo) || (i + 1);
        return MONTH_CHART_LABELS[Math.max(0, Math.min(11, m - 1))] || String(m);
    });

    var cuLinesMonth = ficSatCuartelYearLines(predio, band, 'month', months);
    var mapLineMonth = isSatSplitMode() ? ficSatMapPeriodAxisIndex(months, state.satLeftMonth) : -1;

    ficSatMonthChart = new Chart(ctx, {
        type: 'line',
        plugins: [ficSatMapPeriodLinePlugin],
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'P25 histórico',
                    data: p25,
                    borderColor: 'rgba(29,107,74,0.0)',
                    backgroundColor: 'rgba(29,107,74,0.18)',
                    pointRadius: 0,
                    fill: '+1',
                    spanGaps: true,
                    tension: 0.25,
                },
                {
                    label: 'Rango habitual',
                    data: p75,
                    borderColor: 'rgba(29,107,74,0.0)',
                    backgroundColor: 'rgba(29,107,74,0.18)',
                    pointRadius: 0,
                    fill: false,
                    spanGaps: true,
                    tension: 0.25,
                },
                {
                    label: 'Lo habitual',
                    data: med,
                    borderColor: 'rgba(29,107,74,0.92)',
                    backgroundColor: 'rgba(29,107,74,0.92)',
                    borderWidth: 2,
                    pointRadius: 0,
                    fill: false,
                    spanGaps: true,
                    tension: 0.25,
                },
                {
                    label: cuLinesMonth.length ? 'Todo el predio' : (curYear ? ('Año ' + curYear) : 'Año actual'),
                    data: curVals,
                    borderColor: 'rgba(196, 80, 53, 1)',
                    backgroundColor: 'rgba(196, 80, 53, 1)',
                    borderWidth: 2.6,
                    pointRadius: 2.5,
                    pointHoverRadius: 4,
                    fill: false,
                    spanGaps: false,
                    tension: 0.2,
                },
            ].concat(cuLinesMonth),
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 320 },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    position: 'top', align: 'end',
                    labels: {
                        filter: function (item, data) { return ficSatLegendFilter(item, data.datasets); },
                        boxWidth: 12, boxHeight: 8, font: { size: 11 },
                    },
                },
                tooltip: {
                    callbacks: {
                        label: function (item) {
                            var v = item.parsed.y;
                            if (v == null || !isFinite(v)) return item.dataset.label + ': —';
                            return item.dataset.label + ': ' + v.toFixed(3);
                        },
                    },
                },
                ficSatMapPeriodLine: {
                    index: mapLineMonth >= 0 ? mapLineMonth : null,
                    strokeStyle: 'rgba(29, 107, 74, 0.92)',
                    lineWidth: 2,
                    dash: [5, 4],
                },
            },
            scales: {
                x: {
                    title: { display: true, text: 'Mes', font: { size: 10 } },
                    ticks: { autoSkip: false, maxRotation: 0, font: { size: 10 } },
                    grid: { display: false },
                },
                y: {
                    title: { display: true, text: ficLayerName(band), font: { size: 10 } },
                    ticks: { font: { size: 10 } },
                    grid: { color: 'rgba(0,0,0,0.05)' },
                },
            },
        },
    });
    ficSatMonthChart._ficSatDockSig = ficSatDockSig(predio, band, 'month');
}

function activeChartBand() {
    return state.selectedSource === 'drone' ? activeDroneChartBand() : satChartBand();
}

function ficDroneChartPalette() {
    return ['#1d6b4a', '#2563eb', '#c45035', '#7c5cff', '#ca8a04', '#0891b2'];
}

/** Un color distinto por cuartel, también cuando hay muchos. */
function ficDroneChartColor(i, n) {
    var base = ficDroneChartPalette();
    if (n <= base.length) return base[i % base.length];
    var hue = Math.round((i * 360) / n);
    return 'hsl(' + hue + ', 62%, 36%)';
}

function ficHexToRgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (/^hsl\(/.test(h)) return h.replace(/^hsl\(/, 'hsla(').replace(/\)$/, ', ' + alpha + ')');
    if (h.length < 6) return 'rgba(29,107,74,' + alpha + ')';
    return 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4, 6), 16) + ',' + alpha + ')';
}

function ficDroneSeriesValuesByPeriod(series, periodKeys) {
    var byPk = {};
    (series && series.points ? series.points : []).forEach(function (p) {
        var pk = ficDronePeriodKeyFromPoint(p);
        if (pk) byPk[pk] = p.value;
    });
    return periodKeys.map(function (pk) {
        return byPk[pk] != null && isFinite(Number(byPk[pk])) ? Number(byPk[pk]) : null;
    });
}

function ficBuildDroneChartDatasets(predio, band, items) {
    var bandLab = chartBandOptionLabel(band);
    var periodKeys = items.map(function (it) { return it.period_key; });
    var labels = items.map(function (it) { return it.label; });
    var tsEntry = ficTsEntryForSelection(predio);
    var base = ficTimeseriesForPredio(predio, 'drone');
    var ds = [];

    function histRefValue(series) {
        if (!series) return null;
        var m = series.metrics || {};
        if (m.historical_median != null && isFinite(Number(m.historical_median))) {
            return Number(m.historical_median);
        }
        if (m.historical_mean != null && isFinite(Number(m.historical_mean))) {
            return Number(m.historical_mean);
        }
        var pts = series.points || [];
        return ficMedianOfNumbers(pts.map(function (p) { return p.value; }));
    }

    if (tsEntry && tsEntry._aggregated && tsEntry._cuartelIds && tsEntry._cuartelIds.length && base && base.cuarteles) {
        var idsChart = tsEntry._cuartelIds;
        var many = idsChart.length > 8;
        idsChart.forEach(function (cid, ci) {
            var cu = base.cuarteles[cid];
            var series = ficChartSeriesForBand(cu, band, 'drone');
            if (!series || !series.points || !series.points.length) return;
            var color = ficDroneChartColor(ci, idsChart.length);
            ds.push({
                label: cuartelDisplayLabel(cid),
                data: ficDroneSeriesValuesByPeriod(series, periodKeys),
                borderColor: color,
                backgroundColor: ficHexToRgba(color, 0.12),
                borderWidth: many ? 1.6 : 2,
                pointRadius: many ? 2 : 3,
                pointHoverRadius: 5,
                fill: false,
                tension: 0.2,
            });
        });
        var aggSeries = ficChartSeriesForBand(tsEntry, band, 'drone');
        if (aggSeries && aggSeries.points && aggSeries.points.length) {
            var nAgg = tsEntry._cuartelIds.length;
            ds.push({
                label: 'Todo el predio',
                data: ficDroneSeriesValuesByPeriod(aggSeries, periodKeys),
                borderColor: 'rgba(18, 42, 28, 0.92)',
                backgroundColor: 'rgba(29, 107, 74, 0.12)',
                borderWidth: 3,
                borderDash: nAgg > 1 ? [8, 4] : [],
                pointRadius: 5,
                pointHoverRadius: 7,
                fill: false,
                tension: 0.2,
            });
            var histMed = histRefValue(aggSeries);
            if (histMed != null && isFinite(histMed)) {
                ds.push({
                    label: 'Valor típico',
                    data: labels.map(function () { return histMed; }),
                    borderColor: 'rgba(196, 80, 53, 0.85)',
                    borderDash: [6, 4],
                    borderWidth: 1.5,
                    pointRadius: 0,
                    fill: false,
                });
            }
        }
        if (ds.length) return { labels: labels, datasets: ds };
    }

    var series = ficChartSeriesForBand(tsEntry, band, 'drone');
    periodKeys = items.map(function (it) { return it.period_key; });
    labels = items.map(function (it) { return it.label; });
    var vals = ficDroneSeriesValuesByPeriod(series, periodKeys);
    var cuLabel = state.selectedCuartel ? cuartelDisplayLabel(state.selectedCuartel) : bandLab;
    ds.push({
        label: state.selectedCuartel ? (bandLab + ' · ' + cuLabel) : bandLab,
        data: vals,
        borderColor: 'rgba(29,107,74,0.92)',
        backgroundColor: 'rgba(29,107,74,0.15)',
        borderWidth: 2.2,
        pointRadius: 4,
        pointHoverRadius: 6,
        fill: true,
        tension: 0.2,
    });
    var histMedOne = histRefValue(series);
    if (histMedOne != null && isFinite(histMedOne)) {
        ds.push({
            label: 'Valor típico',
            data: labels.map(function () { return histMedOne; }),
            borderColor: 'rgba(196, 80, 53, 0.85)',
            borderDash: [6, 4],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false,
        });
    }
    return { labels: labels, datasets: ds, periodKeys: periodKeys };
}

function renderDroneChartCanvas() {
    var canvas = document.getElementById('ficSatChartMonthCanvas');
    if (!canvas || typeof Chart === 'undefined') return;
    var predio = state.selectedPredio;
    var band = activeChartBand();
    var bandLab = chartBandOptionLabel(band);
    var chartBand = activeDroneChartBand();
    var items = droneTemporalItems(chartBand);
    var built = ficBuildDroneChartDatasets(predio, band, items);
    var labels = built.labels || [];
    var ds = built.datasets || [];
    var mapLineIdx = ficDroneMapPeriodAxisIndex(items, state.mapPeriodKey);
    if (ficSatMonthChart) { ficSatMonthChart.destroy(); ficSatMonthChart = null; }
    if (ficSatChart) { ficSatChart.destroy(); ficSatChart = null; }
    if (!labels.length || !ds.length) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
        ficSatMonthChart = new Chart(ctx, {
        type: 'line',
        data: { labels: labels, datasets: ds },
        plugins: [ficSatMapPeriodLinePlugin],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 320 },
            onClick: function (_evt, elements) {
                if (!elements.length || !items.length) return;
                var idx = elements[0].index;
                if (items[idx]) {
                    applyDroneFlightPeriod(items[idx].period_key);
                    buildDronePeriodToolbar();
                }
            },
            plugins: {
                legend: {
                    position: 'top',
                    align: 'end',
                    boxWidth: 12,
                    boxHeight: 8,
                    font: { size: 11 },
                    labels: {
                        filter: function (item) {
                            if (ds.length <= 10) return true;
                            return item.text === 'Todo el predio' || item.text === 'Valor típico';
                        },
                    },
                },
                tooltip: {
                    callbacks: {
                        label: function (item) {
                            var v = item.parsed.y;
                            if (v == null || !isFinite(v)) return item.dataset.label + ': —';
                            return item.dataset.label + ': ' + v.toFixed(4);
                        },
                    },
                },
                ficSatMapPeriodLine: {
                    index: mapLineIdx >= 0 ? mapLineIdx : null,
                    strokeStyle: 'rgba(29, 107, 74, 0.92)',
                },
            },
            scales: {
                x: { title: { display: true, text: 'Vuelo', font: { size: 10 } }, grid: { display: false } },
                y: { title: { display: true, text: bandLab, font: { size: 10 } }, grid: { color: 'rgba(0,0,0,0.05)' } },
            },
        },
        });
        ficSatMonthChart._ficDroneDock = true;
        ficSatMonthChart._ficDroneDockSig = String(predio || '') + '|' + band + '|' + String(state.selectedCuartel || '');
    } catch (chartErr) {
        console.warn('Gráfico dron no pudo renderizarse:', chartErr);
        ficSatMonthChart = null;
    }
}

function ficDestroyCharts() {
    if (ficSatChart) { ficSatChart.destroy(); ficSatChart = null; }
    if (ficSatMonthChart) { ficSatMonthChart.destroy(); ficSatMonthChart = null; }
}

function updateSatChartDock(forceRedraw) {
    var dock = document.getElementById('ficSatChartDock');
    var weekWrap = document.getElementById('ficSatChartCanvasWeekWrap');
    var monthWrap = document.getElementById('ficSatChartCanvasMonthWrap');
    var toggle = document.getElementById('ficSatChartToggle');
    var subtitle = document.getElementById('ficSatChartSubtitle');
    var titleEl = document.getElementById('ficSatChartTitle');
    if (!dock || !weekWrap || !monthWrap || !toggle) return;
    var open = satChartIsOpen();
    var isDrone = state.selectedSource === 'drone';
    var seriesMode = isDrone ? 'month' : satChartSeriesMode();
    dock.classList.toggle('fic-sat-chart-dock--collapsed', !open);
    document.getElementById('ficSatBottomStack').classList.toggle('fic-sat-bottom-stack--chart-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Cerrar gráfico' : 'Ver gráfico';
    weekWrap.hidden = !open || seriesMode !== 'week';
    monthWrap.hidden = !open || seriesMode !== 'month';
    ficSyncColorbarBottomOffset();
    if (!open) {
        ficDestroyCharts();
        ficSyncBottomTimeseriesChrome();
        return;
    }

    var band = activeChartBand();
    var predio = state.selectedPredio;
    var entry = ficTsEntryForSelection(predio);
    var hasData = !!ficChartSeriesForBand(entry, band, state.selectedSource);
    titleEl.textContent = ficLayerName(band) + ' · ' +
        (state.selectedCuartel ? cuartelDisplayLabel(state.selectedCuartel) : 'Todo el predio');
    if (!hasData) {
        subtitle.textContent = isDrone && state.selectedCuartel
            ? 'Este cuartel no tiene serie de dron: los vuelos no lo cubren.'
            : 'No hay datos para este gráfico.';
        weekWrap.hidden = true;
        monthWrap.hidden = true;
        ficDestroyCharts();
        return;
    }
    subtitle.textContent = isDrone
        ? (!state.selectedCuartel
            ? 'Cada línea de color es un cuartel. La línea oscura es todo el predio. Pasa el mouse por un punto para ver el nombre.'
            : 'Valor en cada vuelo. Toca un punto para verlo en el mapa.')
        : (!state.selectedCuartel && cuartelesForPredio(predio).length > 1
            ? 'Cada línea de color es un cuartel este año. La línea roja es todo el predio. La franja verde es lo habitual.'
            : 'La línea roja es este año. La franja verde es lo habitual en años anteriores.');
    if (isDrone) {
        if (forceRedraw || !ficDroneTryRefreshMapPeriodLineOnly()) renderDroneChartCanvas();
        return;
    }
    if (!forceRedraw && ficSatTryRefreshMapPeriodLineOnly(predio, band, seriesMode)) return;
    ficDestroyCharts();
    if (seriesMode === 'week') renderSatChartCanvas();
    else renderSatMonthChartCanvas();
}

/** Muestra u oculta el split stage vs el mapa normal. */
function applySatSplitVisibility() {
    var splitStage = document.getElementById('ficSatSplitStage');
    var mapaEl = document.getElementById('mapa');
    var temporalBlock = document.getElementById('ficSatTemporalBlock');
    if (!splitStage || !mapaEl) return;
    var isSplit = isSatSplitMode();
    splitStage.hidden = !isSplit;
    mapaEl.style.display = isSplit ? 'none' : '';
    if (temporalBlock) temporalBlock.hidden = !isSplit;
    if (!isSplit) {
        state._satMapFitSig = null;
        var splitEl = document.getElementById('ficSatSplitStage');
        if (splitEl) splitEl.style.removeProperty('--fic-sat-period-float-measured');
        ficSyncColorbarBottomOffset();
        if (mapa) mapa.invalidateSize({ animate: false });
    }
    if (isSplit) {
        state._ficSatNoClip = ficSatResolveNoClipDefault();
        if (state._ficSatNoClip) ficSatFallbackShowRasters();
        ensureSatLeftDefaults();
        initSatCompareMap();
        bindSatModeBarPills();
        bindSatChartControls();
        syncSatModeBar();
        setTimeout(function () {
            ficSyncMapChromeInset();
            if (mapaSat) mapaSat.invalidateSize({ animate: false });
            updateSatSplitOverlays();
            renderAOI();
            updateSatChartDock(true);
            applySatSwipeClip();
            if (state._ficSatNoClip) ficSatFallbackShowRasters();
        }, 120);
        setTimeout(function () {
            if (!mapaSat || !isSatSplitMode()) return;
            mapaSat.invalidateSize({ animate: false });
            applySatSwipeClip();
        }, 400);
    }
    ficSyncMapChromeInset();
    ficSyncSatPlotChromeVisibility();
    ficSyncColorbarBottomOffset();
    ficSyncMapNoteVisibility();
    syncSatCompareYearSubtitles();
    ficSyncLidarAttrPanelVisibility();
    ficSyncBottomTimeseriesChrome();
}

var _ficMapLayoutRefreshGen = 0;
var _ficMapClipTimer = null;
var _ficCuartelApplyGen = 0;

function ficRestoreMainMapVisibility() {
    var mapEl = document.getElementById('mapa');
    var isLidar = state.selectedSource === 'drone' &&
        String(state.mapLayerKind || '').toLowerCase() === 'lidar';
    if (!isLidar) {
        if (typeof FicLidar3d !== 'undefined') FicLidar3d.showView(false);
        if (mapEl) {
            mapEl.style.visibility = '';
            mapEl.style.opacity = '';
            mapEl.style.pointerEvents = '';
        }
        document.body.classList.remove('fic-mode-lidar-3d');
    }
}

/** Repinta overlays del mapa principal de forma síncrona; recortes en diferido (evita mapa en blanco). */
function ficRefreshMainMapOverlays(opts) {
    opts = opts || {};
    if (isSatSplitMode()) {
        if (mapaSat) mapaSat.invalidateSize({ animate: false });
        updateSatSplitOverlays();
        renderAOI();
        ficSyncRasterCuartelClips(true);
        return;
    }
    if (!mapa) return;
    ficRestoreMainMapVisibility();
    if (opts.forceFit) state._lastMapFitContextKey = null;
    if (state.selectedPredio && !state.mapPeriodKey) {
        if (state.selectedSource === 'drone') {
            ensureDroneMapPeriodKey(state.mapLayerKind);
        } else {
            state.mapPeriodKey = findLatestPeriodKey(state.selectedPredio, state.mapLayerKind);
        }
    }
    mapa.invalidateSize({ animate: false });
    renderAOI();
    updateMapOverlay();
    var gen = ++_ficMapLayoutRefreshGen;
    function syncClipsLater() {
        if (gen !== _ficMapLayoutRefreshGen || !mapa || isSatSplitMode()) return;
        mapa.invalidateSize({ animate: false });
        ficSyncRasterCuartelClips(true);
    }
    requestAnimationFrame(syncClipsLater);
    if (_ficMapClipTimer) clearTimeout(_ficMapClipTimer);
    _ficMapClipTimer = setTimeout(syncClipsLater, 180);
    setTimeout(syncClipsLater, 400);
}

function ficClearMainMapRasterOverlays() {
    if (!mapa) return;
    [rasterOverlay, rasterDroneRgb, rasterDroneIndex].forEach(function (ov) {
        if (!ov) return;
        var el = ov.getElement && ov.getElement();
        if (el) {
            el.style.clipPath = '';
            var img = el.tagName === 'IMG' ? el : el.querySelector('img');
            if (img) img.style.clipPath = '';
        }
        mapa.removeLayer(ov);
    });
    rasterOverlay = null;
    rasterDroneRgb = null;
    rasterDroneIndex = null;
}

/** Capas base del mapa principal (referencias para alternar relieve / Esri imagen). */
var ficBaseTopo = null;
var ficBaseSat = null;
var ficBaseOsm = null;
var ficBaseDark = null;

/** Con ráster satélite/dron visible: basemap Esri y zoom máximo alineado a tiles. Sin ráster: relieve y zoom 24. */
function ficEnsureMainMapBasemapForRaster(showRaster) {
    if (!mapa || !ficBaseTopo || !ficBaseSat) return;
    var toRemove = [];
    mapa.eachLayer(function (ly) {
        if (ly instanceof L.TileLayer) toRemove.push(ly);
    });
    toRemove.forEach(function (ly) {
        mapa.removeLayer(ly);
    });
    if (showRaster) {
        ficBaseSat.addTo(mapa);
        mapa.setMaxZoom(FIC_MAP_USER_MAX_ZOOM);
    } else {
        ficBaseTopo.addTo(mapa);
        mapa.setMaxZoom(24);
    }
}

/** Centro por defecto en la zona FIC (Valparaíso/Los Andes), no Santiago. */
var FIC_DEFAULT_MAP_CENTER = [-32.82, -70.94];
var FIC_DEFAULT_MAP_ZOOM = 11;

function ficBoundsFromCuartelIds(cids) {
    var fitBounds = null;
    (cids || []).forEach(function (cid) {
        var b = ficBoundsFromCuartelFeature(cid);
        if (!b || !b.isValid()) return;
        fitBounds = fitBounds ? fitBounds.extend(b) : b;
    });
    return fitBounds && fitBounds.isValid() ? fitBounds : null;
}

/** Vista inicial del mapa según cuarteles del usuario (antes de cargar metadata/rásteres). */
function ficGetMapInitialView() {
    applyAuthSessionToUi();
    syncSelectionFromContext();
    var cids = cuartelesForCurrentContext();
    var bounds = ficBoundsFromCuartelIds(cids);
    if (!bounds && state.aoi && state.aoi.features && state.aoi.features.length) {
        bounds = ficBoundsFromCuartelIds(
            state.aoi.features.map(function (f) {
                return ficTrim((f.properties || {}).id_cuartel || '');
            }).filter(Boolean)
        );
    }
    if (bounds && bounds.isValid()) {
        var c = bounds.getCenter();
        return { center: [c.lat, c.lng], zoom: FIC_DEFAULT_MAP_ZOOM, bounds: bounds };
    }
    return { center: FIC_DEFAULT_MAP_CENTER.slice(), zoom: FIC_DEFAULT_MAP_ZOOM, bounds: null };
}

function initMap() {
    if (mapa) return;
    var iv = ficGetMapInitialView();
    mapa = L.map('mapa', { center: iv.center, zoom: iv.zoom, zoomControl: false, maxZoom: 24 });
    mapa.createPane('ficCuartelPane');
    mapa.getPane('ficCuartelPane').style.zIndex = '650';
    L.control.zoom({ position: 'topright' }).addTo(mapa);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(mapa);
    ficBaseDark = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '© <a href="https://carto.com/">Carto</a>',
        maxZoom: 24,
        maxNativeZoom: 20,
    });
    ficBaseSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: '© Esri',
        maxZoom: 24,
        maxNativeZoom: FIC_ESRI_MAX_NATIVE_ZOOM,
    });
    ficBaseTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
        attribution: '© Esri',
        maxZoom: 24,
        maxNativeZoom: 19,
    });
    /** OSM: buen detalle hasta ~z19 sin “map data not yet available”; no es imagen satélite. */
    ficBaseOsm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 24,
        maxNativeZoom: 19,
    });
    ficBaseTopo.addTo(mapa);
    L.control.layers(
        {
            'Mapa de relieve': ficBaseTopo,
            'Imagen satélite (Esri)': ficBaseSat,
            'Mapa callejero (OSM)': ficBaseOsm,
            'Mapa oscuro (Carto)': ficBaseDark,
        },
        {},
        { position: 'bottomright', collapsed: true }
    ).addTo(mapa);
    ficEnsureRasterClipMapListeners(mapa, 'main');
    ficSyncMapChromeInset();
    if (iv.bounds && iv.bounds.isValid()) {
        mapa.fitBounds(iv.bounds.pad(0.12), Object.assign({ animate: false }, ficMainMapRasterFitBoundsOpts()));
    }
}

function ficNormalizeAoiFeatureCollection(fc) {
    if (!fc || typeof fc !== 'object') return fc;
    if (fc.crs) delete fc.crs;
    return fc;
}

function ficCurrentAoiGeojson() {
    return state.aoi;
}

var _ficGeoReady = null;
/** Cuarteles, base de datos e índice: en paralelo y una sola vez. */
function ficEnsureGeoContextLoaded() {
    if (!_ficGeoReady) {
        _ficGeoReady = Promise.all([loadPrediosAoiGeojson(), loadFicDatabaseCsv(), loadCuartelesIndex()])
            .then(function () {
                Object.keys(state.cuartelesIndex).forEach(function (cid) {
                    var row = state.ficDbByCuartel[cid];
                    var idx = state.cuartelesIndex[cid];
                    if (row && idx && idx.predio_id) row.predio_id = String(idx.predio_id).toLowerCase();
                });
            });
    }
    return _ficGeoReady;
}

async function loadPrediosAoiGeojson() {
    const staticCuarteles = BASE + '/vectors/cuarteles/cuarteles.geojson';
    const sourceCuarteles = SOURCE_DATA_ROOT + '/vectores/cuarteles/cuarteles.geojson';
    state.aoi = null;
    for (const url of [staticCuarteles, sourceCuarteles]) {
        try {
            state.aoi = ficNormalizeAoiFeatureCollection(await fetchJson(url));
            break;
        } catch (e1) {
            console.warn('cuarteles.geojson no disponible (' + url + '):', e1.message || e1);
        }
    }
    if (!state.aoi) {
        console.error('No se pudo cargar cuarteles.geojson; el recorte del mapa no funcionará.');
    }
}

async function fetchJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error('No se pudo cargar ' + url);
    return response.json();
}

/** Estado sobre el mapa: texto de carga, error con «Reintentar» o nada. */
function ficBusy(text) {
    document.getElementById('ficStatus').hidden = !text;
    document.getElementById('ficStatusSpin').hidden = false;
    document.getElementById('ficStatusRetry').hidden = true;
    if (text) document.getElementById('ficStatusText').textContent = text;
}

function ficFail(text, retry) {
    ficBusy(text);
    document.getElementById('ficStatusSpin').hidden = true;
    var btn = document.getElementById('ficStatusRetry');
    btn.hidden = false;
    btn.onclick = retry;
}

var _ficToastTimer = null;
function ficToast(text) {
    var el = document.getElementById('ficToast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(_ficToastTimer);
    _ficToastTimer = setTimeout(function () { el.hidden = true; }, 5000);
}

async function loadManifest() {
    state.manifest = await fetchJson(BASE + '/sources_manifest.json');
    var satKey = getSatelliteSourceKey();
    await Promise.all([
        ficEnsureGeoContextLoaded(),
        ensureDroneDatasetLoaded(),
        satKey ? loadSourceData(satKey) : null
    ]);
    if (typeof FicLidar3d !== 'undefined') FicLidar3d.bind(state, BASE);
}

var _ficSourceGen = 0;
async function setSource(sourceKey) {
    var srcs = (state.manifest && state.manifest.sources) || {};
    if (!srcs[sourceKey]) {
        var fallbackKey = getSatelliteSourceKey();
        if (!fallbackKey || !srcs[fallbackKey]) return;
        sourceKey = fallbackKey;
    }
    var myGen = ++_ficSourceGen;
    if (!state.metadata[sourceKey]) ficBusy('Cargando imágenes…');
    try {
        await loadSourceData(sourceKey);
    } catch (e) {
        console.error(e);
        if (myGen === _ficSourceGen) {
            ficFail('No pudimos cargar estas imágenes. Revisa la conexión.', function () { void setSource(sourceKey); });
        }
        return;
    }
    // Si mientras cargaba se eligió otra fuente, manda la última elección.
    if (myGen !== _ficSourceGen) return;
    ficBusy('');
    var prevSource = state.selectedSource;
    state.selectedSource = sourceKey;
    if (isSatelliteSourceKey(sourceKey)) state.satProduct = sourceKey;
    if (prevSource !== sourceKey) {
        if (sourceKey === 'sentinel1') {
            var s1ok = String(state.mapLayerKind || '').toUpperCase();
            if (FIC_S1_OPERATIVE_BANDS.indexOf(s1ok) < 0) state.mapLayerKind = 'RVI';
        } else if (sourceKey === 'sentinel2') {
            var s2ok = String(state.mapLayerKind || '').toUpperCase();
            if (FIC_SAT_OPERATIVE_BANDS.indexOf(s2ok) < 0) state.mapLayerKind = 'NDVI';
        }
        state.mapPeriodKey = null;
        state._lastMapFitContextKey = null;
        state._satMapFitSig = null;
        state._satOverlaySig = null;
        ficResetSatOverlaySig();
        state._ficSatNoClip = ficSatResolveNoClipDefault();
        if (_ficClipDebounceTimer) {
            clearTimeout(_ficClipDebounceTimer);
            _ficClipDebounceTimer = null;
        }
    }
    if (state.selectedSource !== 'drone' || String(state.mapLayerKind || '').toLowerCase() !== 'lidar') {
        ficSyncLidarAttrPanelVisibility();
        if (typeof FicLidar3d !== 'undefined') FicLidar3d.showView(false);
    }
    if (isSatSplitMode()) ensureSatLeftDefaults();
    buildSelectors();
    buildCuartelSelect();
    renderAll({ forceMapRefresh: prevSource !== sourceKey });
    syncSourcePillsDom();
    ficEnsureDroneOpacityControl();
    ficSyncMetricsChartChrome(false);
}

/** Si el dron ya no aplica al contexto, vuelve a satélite (evita quedar en dron sin pill). */
async function ensureMapSourceMatchesPillsPolicy() {
    var satKey = getSatelliteSourceKey();
    if (satKey && !contextShowsDronePill() && state.selectedSource === 'drone') {
        ficToast('Este predio no tiene vuelos de dron. Te mostramos el satélite.');
        await setSource(satKey);
        return true;
    }
    return false;
}

function currentSource() { return state.manifest.sources[state.selectedSource] || {}; }
function currentMeta() {
    return normalizeSourcePayload(state.metadata[state.selectedSource] || { predios: {}, indices: {}, periods: [], rasters: {}, summary: {} });
}
function currentPredios() { return Object.keys(currentMeta().predios || {}); }

function ficParseCompactRasterKey(rk, meta) {
    rk = String(rk || '').toLowerCase();
    if (!rk) return null;
    var indices = (meta && meta.indices) || {};
    var ixKeys = Object.keys(indices).map(function (k) { return String(k).toLowerCase(); });
    ixKeys.sort(function (a, b) { return b.length - a.length; });
    for (var ii = 0; ii < ixKeys.length; ii++) {
        var ix = ixKeys[ii];
        var suf = '_' + ix;
        if (!rk.endsWith(suf)) continue;
        var rest = rk.slice(0, -suf.length);
        var m = rest.match(/^(.+?)_((?:monthly|weekly)_.+|\d{8})$/);
        if (!m) continue;
        return { predio_id: m[1], period_key: m[2], index: ix };
    }
    return null;
}

function predioHasRasterForMapPeriod(wid, periodKey, indexKey) {
    if (!wid || !periodKey) return false;
    var meta = currentMeta();
    var ix = String(indexKey || 'ndvi').toLowerCase();
    var rk = (String(wid).toLowerCase() + '_' + String(periodKey) + '_' + ix).toLowerCase();
    if (meta.rasters && meta.rasters[rk]) return true;
    var band = satBand();
    if (String(band).toLowerCase() !== ix) {
        rk = (String(wid).toLowerCase() + '_' + String(periodKey) + '_' + String(band).toLowerCase()).toLowerCase();
        if (meta.rasters && meta.rasters[rk]) return true;
    }
    return false;
}

function findLatestPeriodKey(wid, indexKey) {
    var ix = String(indexKey || '').toLowerCase();
    if (ix === 'lidar') {
        var dm = state.metadata.drone || currentMeta();
        var pcs = dm.pointclouds || {};
        var prefix = String(wid).toLowerCase() + '_';
        var lidarKeys = [];
        Object.keys(pcs).forEach(function (stem) {
            if (stem.indexOf(prefix) !== 0) return;
            var e = pcs[stem];
            if (e && e.period_key) lidarKeys.push(e.period_key);
            else {
                var pk = stem.slice(prefix.length);
                if (pk) lidarKeys.push(pk);
            }
        });
        if (lidarKeys.length) {
            lidarKeys.sort(function (a, b) { return String(b).localeCompare(String(a)); });
            return lidarKeys[0];
        }
    }
    var meta = currentMeta();
    var rasters = meta.rasters || {};
    var keys = [];
    var widLow = String(wid).toLowerCase();
    Object.keys(rasters).forEach(function (rk) {
        var r = rasters[rk];
        if (!r) return;
        if (r.period_key && String(r.predio_id || '').toLowerCase() === widLow &&
            String(r.index || '').toLowerCase() === ix) {
            keys.push(r.period_key);
            return;
        }
        var parsed = ficParseCompactRasterKey(rk, meta);
        if (!parsed || parsed.predio_id !== widLow || parsed.index !== ix) return;
        keys.push(parsed.period_key);
    });
    if (!keys.length) return null;
    var order = (meta.periods || []).map(function (p) { return p.key; });
    function score(pk) {
        var s = String(pk).trim();
        if (/^\d{8}$/.test(s)) return parseInt(s, 10);
        var mMonth = s.match(/_(?:hist|current)_(\d{2})$/i);
        if (mMonth) return parseInt(mMonth[1], 10);
        var mWeek = s.match(/_w(\d{2})$/i);
        if (mWeek) return parseInt(mWeek[1], 10);
        var m = s.match(/^(\d{4})_/);
        var y = m ? parseInt(m[1], 10) : 0;
        var si = order.indexOf(pk);
        return y * 1000 + (si >= 0 ? si : 0);
    }
    keys.sort(function (a, b) { return score(b) - score(a); });
    return keys[0];
}

function dronePeriodSortScore(pk, order) {
    var s = String(pk).trim();
    if (/^\d{8}$/.test(s)) return parseInt(s, 10);
    var m = s.match(/^(\d{4})_/);
    var y = m ? parseInt(m[1], 10) : 0;
    var si = order.indexOf(pk);
    return y * 1000 + (si >= 0 ? si : 0);
}

/** 20260812 → "12 ago 2026". */
function ficFechaCorta(pk) {
    var m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(pk || '').trim());
    var meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return m && meses[m[2] - 1] ? Number(m[3]) + ' ' + meses[m[2] - 1] + ' ' + m[1] : '';
}

function dronePeriodMetaLabel(pk) {
    var meta = ((state.metadata.drone || {}).periods || []).filter(function (p) { return p.key === pk; })[0];
    if (meta && meta.label) return meta.label;
    var s = String(pk).trim();
    if (/^\d{8}$/.test(s)) {
        return 'Vuelo ' + s.slice(6, 8) + '/' + s.slice(4, 6) + '/' + s.slice(0, 4);
    }
    return s;
}

/** Todas las fechas de vuelo del predio (rasters + LiDAR), más reciente primero. */
function droneFlightPeriodKeysForPredio(wid) {
    if (!wid) return [];
    var keys = {};
    var dm = state.metadata.drone || {};
    var rasters = dm.rasters || {};
    Object.keys(rasters).forEach(function (rk) {
        var r = rasters[rk];
        if (!r) return;
        if (String(r.predio_id).toLowerCase() !== String(wid).toLowerCase()) return;
        if (r.period_key) keys[r.period_key] = true;
    });
    var pcs = dm.pointclouds || {};
    var prefix = String(wid).toLowerCase() + '_';
    Object.keys(pcs).forEach(function (stem) {
        if (stem.indexOf(prefix) !== 0) return;
        var e = pcs[stem];
        if (e && e.period_key) keys[e.period_key] = true;
        else {
            var pk = stem.slice(prefix.length);
            if (pk) keys[pk] = true;
        }
    });
    var order = ((state.metadata.drone || {}).periods || []).map(function (p) { return p.key; });
    return Object.keys(keys).sort(function (a, b) {
        return dronePeriodSortScore(b, order) - dronePeriodSortScore(a, order);
    });
}

function resolveMapPeriodKeyForContext(wid, layerKind, previousKey) {
    if (!wid) return null;
    if (state.selectedSource !== 'drone') {
        if (previousKey && predioHasRasterForMapPeriod(wid, previousKey, layerKind)) {
            return previousKey;
        }
        if (isSatSplitMode()) {
            ensureSatMapPeriodHasRaster();
            var viewMode = state.satViewMode || 'monthly';
            var pill = satCurrentPillValue(viewMode);
            var rightCk = satCompositeKeyForPill('right', viewMode, pill);
            var leftCk = satCompositeKeyForPill('left', viewMode, pill);
            if (rightCk && predioHasRasterForMapPeriod(wid, rightCk, layerKind)) return rightCk;
            if (leftCk && predioHasRasterForMapPeriod(wid, leftCk, layerKind)) return leftCk;
        }
        return findLatestPeriodKey(wid, layerKind);
    }
    var items = droneTemporalItems(layerKind);
    if (!items.length) return findLatestPeriodKey(wid, layerKind);
    var keys = items.map(function (it) { return it.period_key; });
    if (previousKey && keys.indexOf(previousKey) >= 0) return previousKey;
    return items[items.length - 1].period_key;
}

function selectedPeriod() {
    return state.mapPeriodKey || '';
}
function selectedIndex() {
    var el = document.getElementById('mapIndex');
    if (el && el.value) return el.value;
    return state.mapLayerKind || 'ndvi';
}

var mapIndexSelectBound = false;
var _droneOpacityRangeBound = false;

function ficEnsureDroneOpacityControl() {
    var wrap = document.getElementById('ficDroneIndexOpacityWrap');
    var rng = document.getElementById('ficDroneIndexOpacity');
    if (!wrap || !rng) return;
    if (isSatSplitMode() || state.selectedSource !== 'drone') {
        wrap.hidden = true;
        wrap.classList.remove('is-visible');
        return;
    }
    var show = state.mapLayerKind === 'ndvi' || state.mapLayerKind === 'ndwi';
    wrap.hidden = !show;
    wrap.classList.toggle('is-visible', show);
    if (!show) return;
    if (!window._ficDroneOpacityLoaded) {
        window._ficDroneOpacityLoaded = true;
        try {
            var sv = localStorage.getItem('fic_drone_index_opacity_pct');
            if (sv != null && sv !== '') {
                var p = parseInt(sv, 10);
                if (!isNaN(p) && p > 0) state.droneIndexOpacity = Math.max(0, Math.min(1, p / 100));
            } else {
                state.droneIndexOpacity = 1.0;
            }
        } catch (e0) { /* noop */ }
    }
    if (state.droneIndexOpacity <= 0) state.droneIndexOpacity = 1.0;
    rng.value = String(Math.round(state.droneIndexOpacity * 100));
    rng.setAttribute('aria-valuenow', rng.value);
    if (!_droneOpacityRangeBound) {
        _droneOpacityRangeBound = true;
        rng.addEventListener('input', function () {
            if (isSatSplitMode() || state.selectedSource !== 'drone') return;
            var pct = parseInt(rng.value, 10);
            if (isNaN(pct)) pct = 85;
            state.droneIndexOpacity = Math.max(0, Math.min(1, pct / 100));
            rng.setAttribute('aria-valuenow', String(pct));
            try { localStorage.setItem('fic_drone_index_opacity_pct', String(pct)); } catch (e1) { /* noop */ }
            if (state.selectedSource === 'drone' && rasterDroneIndex && typeof rasterDroneIndex.setOpacity === 'function') {
                rasterDroneIndex.setOpacity(state.droneIndexOpacity);
            }
        });
    }
}

/** Nombre simple y nombre técnico de cada capa. */
var FIC_LAYER_NAMES = {
    rgb: ['Foto', 'Color real'],
    ndvi: ['Vigor', 'NDVI'],
    ndwi: ['Agua', 'NDWI'],
    ndci: ['Clorofila', 'NDCI'],
    thermal: ['Temperatura', 'Térmica'],
    lidar: ['Vista 3D', 'LiDAR'],
    ndmi: ['Humedad', 'NDMI'],
    mndwi: ['Agua en suelo', 'MNDWI'],
    psri: ['Madurez', 'PSRI'],
    evi: ['Vigor denso', 'EVI'],
    msavi: ['Brotes', 'MSAVI'],
    gndvi: ['Verdor', 'GNDVI'],
    mcari: ['Clorofila', 'MCARI'],
    rededge_position: ['Estado de hoja', 'Red edge'],
    rvi: ['Biomasa', 'RVI'],
    vv_db: ['Radar VV', 'dB'],
    vh_db: ['Radar VH', 'dB'],
    ssm: ['Humedad suelo', 'SSM']
};
var FIC_MAIN_LAYERS = ['rgb', 'ndvi', 'ndwi', 'ndci', 'thermal', 'lidar', 'ndmi', 'mndwi', 'psri', 'rvi', 'ssm'];
var _ficShowAllLayers = false;

function ficLayerName(kind) {
    var k = String(kind || '').toLowerCase();
    return FIC_LAYER_NAMES[k] ? FIC_LAYER_NAMES[k][0] : k.toUpperCase();
}

/** Botones de capas; ``#mapIndex`` guarda el valor y dispara el cambio. */
function ficRenderLayerButtons() {
    var box = document.getElementById('ficLayerButtons');
    var sel = document.getElementById('mapIndex');
    if (!box || !sel) return;
    var active = String(state.mapLayerKind || '').toLowerCase();
    var keys = Array.prototype.map.call(sel.options, function (o) { return o.value; });
    function rank(k) {
        var i = FIC_MAIN_LAYERS.indexOf(String(k).toLowerCase());
        return i < 0 ? 99 : i;
    }
    keys.sort(function (a, b) { return rank(a) - rank(b); });
    var hiddenCount = 0;
    box.innerHTML = '';
    keys.forEach(function (key) {
        var k = String(key).toLowerCase();
        if (rank(key) === 99 && !_ficShowAllLayers && k !== active) { hiddenCount += 1; return; }
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fic-layer';
        btn.dataset.layer = key;
        btn.setAttribute('aria-pressed', String(k === active));
        btn.innerHTML = '<b>' + ficEscapeHtml(ficLayerName(k)) + '</b><small>' +
            ficEscapeHtml((FIC_LAYER_NAMES[k] || ['', ''])[1]) + '</small>';
        btn.addEventListener('click', function () {
            if (sel.value === key && k === active) return;
            sel.value = key;
            sel.dispatchEvent(new Event('change'));
        });
        box.appendChild(btn);
    });
    if (hiddenCount || _ficShowAllLayers) {
        var more = document.createElement('button');
        more.type = 'button';
        more.className = 'fic-layer-more';
        more.textContent = _ficShowAllLayers ? 'Ver menos' : 'Ver ' + hiddenCount + ' más';
        more.addEventListener('click', function () {
            _ficShowAllLayers = !_ficShowAllLayers;
            ficRenderLayerButtons();
        });
        box.appendChild(more);
    }
}

function updateMapLayerHint() {
    ficRenderLayerButtons();
    ficUpdateIndexDescription();
    ficUpdateLidarAttrDescription();
    ficSyncDroneMapTitle();
}

/** Textos de atributos LiDAR para el agricultor. */
var FIC_LIDAR_ATTR_DESCRIPTIONS = {
    rgb: 'Foto a color de cada punto del vuelo. Úsala como referencia visual del terreno y el cultivo.',
    canopy: 'Qué tan alta es cada planta, medida desde el suelo. Azul: bajo. Naranjo: alto.',
    classification: 'Tipo de superficie (suelo, vegetación, construcciones, etc.). Sirve para separar el cultivo de otros elementos del paisaje.'
};

function ficLidarAttrDescriptionText(attrId) {
    var k = String(attrId || state.lidarAttribute || 'rgb').toLowerCase();
    if (FIC_LIDAR_ATTR_DESCRIPTIONS[k]) return FIC_LIDAR_ATTR_DESCRIPTIONS[k];
    var attrs = (currentMeta().lidar_attributes || {});
    var info = attrs[k] || {};
    if (info && ficTrim(info.description)) return ficTrim(info.description);
    return 'Atributo de la nube de puntos LiDAR.';
}

function ficUpdateLidarAttrDescription() {
    var box = document.getElementById('ficLidarAttrDesc');
    var labelEl = document.getElementById('ficLidarAttrDescLabel');
    var textEl = document.getElementById('ficLidarAttrDescText');
    if (!box || !labelEl || !textEl) return;
    if (!ficIsLidarAttrPanelActive() || !state.selectedPredio) {
        box.hidden = true;
        return;
    }
    var attrId = state.lidarAttribute || 'rgb';
    var attrs = (currentMeta().lidar_attributes || {});
    var info = attrs[attrId] || {};
    labelEl.textContent = FicLidar3d.attrName(attrId);
    textEl.textContent = ficLidarAttrDescriptionText(attrId);
    box.hidden = false;
}

/** Textos de índices para agricultores (ref. Sentinel Hub S2). Lectura relativa al rango del mapa. */
var FIC_INDEX_DESCRIPTIONS = {
    rgb: {
        what: 'Foto a color del campo, como la verías a simple vista.',
        map: 'Úsala para ubicarte, reconocer caminos y comparar con los mapas de índices.'
    },
    ndvi: {
        what: 'Actividad de la vegetación (verdor y biomasa).',
        map: 'Compara zonas del cuartel entre sí: dónde el valor es relativamente más alto o más bajo dentro de la escala.',
        chart: 'Revisa si el índice sube o baja en el tiempo y entre fechas del comparador.'
    },
    ndwi: {
        what: 'Agua libre en la superficie (charcos, canales, zonas encharcadas).',
        map: 'Muestra dónde hay valores relativamente mayores o menores dentro de este predio y fecha.',
        chart: 'El gráfico ayuda a seguir cambios de humedad superficial entre períodos.'
    },
    ndci: {
        what: 'Contenido de clorofila en el cultivo (índice de borde rojo).',
        map: 'Compara zonas con valores relativamente más altos o más bajos dentro del cuartel.',
        chart: 'Sigue la evolución temporal de la clorofila entre vuelos.'
    },
    ndmi: {
        what: 'Humedad en el follaje de las plantas.',
        map: 'Indica diferencias relativas entre zonas; revísalo junto al riego, suelo y clima.',
        chart: 'Compara la evolución del índice para detectar tendencias de estrés hídrico.'
    },
    evi: {
        what: 'Vigor del cultivo, especialmente con dosel cerrado.',
        map: 'Útil para ver manchas con desarrollo relativamente mayor o menor dentro del cuartel.',
        chart: 'Sigue la curva temporal para comparar etapas del ciclo.'
    },
    msavi: {
        what: 'Cobertura vegetal al inicio del ciclo, cuando aún se ve suelo.',
        map: 'Compara brotes y emergencia entre zonas del mismo cuartel.',
        chart: 'Observa cómo evoluciona la cobertura en las primeras semanas.'
    },
    gndvi: {
        what: 'Contenido de clorofila y verdor del cultivo.',
        map: 'Destaca zonas con valores relativamente distintos (crecimiento, nutrición o variedad).',
        chart: 'Compara fechas para ver si el verdor mejora o se estanca.'
    },
    mcari: {
        what: 'Contenido de clorofila en las hojas (nutrición foliar).',
        map: 'Las diferencias entre zonas pueden señalar variación nutricional dentro del cuartel.',
        chart: 'Revisa la tendencia temporal antes de interpretar una sola imagen.'
    },
    rededge_position: {
        what: 'Posición del espectro «red edge», ligada al estado del cultivo.',
        map: 'Compara zonas con valores relativamente altos o bajos expresados en nanómetros.',
        chart: 'Los cambios en el tiempo pueden reflejar vigor, madurez o estrés.'
    },
    psri: {
        what: 'Indicador de senescencia o madurez del cultivo.',
        map: 'Muestra dónde el valor es relativamente mayor o menor dentro del cuartel.',
        chart: 'Un aumento sostenido en el gráfico puede anticipar madurez o estrés tardío.'
    },
    mndwi: {
        what: 'Agua en suelo y superficies húmedas (útil en campo abierto).',
        map: 'Señala zonas con humedad relativa mayor o menor en esta vista.',
        chart: 'Útil para seguir encharcamientos o exceso de humedad en el tiempo.'
    },
    thermal: {
        what: 'Temperatura de la superficie del cultivo.',
        map: 'Compara zonas más cálidas o más frías respecto al resto de la imagen.'
    },
    lidar: {
        what: 'El terreno y las plantas en 3D.',
        map: 'Permite ver relieve y altura del cultivo por zona.'
    },
    rvi: {
        what: 'Índice de vegetación radar (RVI) a partir de VV y VH de Sentinel-1.',
        map: 'Valores más altos suelen asociarse a más biomasa o dosel más denso, siempre relativo a este predio.',
        chart: 'Compara la evolución semanal o mensual del RVI entre el histórico y el año actual.'
    },
    vv_db: {
        what: 'Retrodispersión γ0 en polarización VV, en decibeles.',
        map: 'Zonas más claras u oscuras indican diferencias de rugosidad y humedad superficial.',
        chart: 'Sigue cambios de retrodispersión en el tiempo (lluvia, labranza, cobertura).'
    },
    vh_db: {
        what: 'Retrodispersión γ0 en polarización VH, en decibeles.',
        map: 'Sensible a volumen de vegetación; compara zonas del cuartel dentro de la escala.',
        chart: 'Útil junto a RVI para ver cambios de estructura del cultivo.'
    },
    ssm: {
        what: 'Humedad relativa del suelo estimada por cambio de VV (modelo tipo TU Wien).',
        map: '0–1 relativo a la serie del píxel; se enmascaran agua permanente y zonas muy brillantes (urbano).',
        chart: 'Compara humedad relativa entre semanas; no es un % volumétrico de laboratorio.'
    }
};

function ficIndexDescriptionParts(kind) {
    var k = String(kind || '').toLowerCase();
    if (FIC_INDEX_DESCRIPTIONS[k]) return FIC_INDEX_DESCRIPTIONS[k];
    var metaIdx = currentMeta().indices || {};
    var info = metaIdx[k] || metaIdx[k.toUpperCase()] || {};
    var fallback = (info && ficTrim(info.description)) ? ficTrim(info.description) : 'Capa espectral del mapa.';
    return { what: fallback, map: 'Compara zonas del cuartel entre sí dentro de la escala del mapa.' };
}

function ficIndexHasChartSeries(kind) {
    var k = String(kind || '').toLowerCase();
    if (!k || k === 'rgb' || k === 'thermal' || k === 'lidar') return false;
    if (state.selectedSource === 'drone') {
        return droneChartBandList().indexOf(k) >= 0;
    }
    return satChartBandList().indexOf(k) >= 0 || satChartBandList().indexOf(k.toUpperCase()) >= 0;
}

function ficUpdateIndexDescription() {
    var box = document.getElementById('ficIndexDesc');
    var labelEl = document.getElementById('ficIndexDescLabel');
    var whatEl = document.getElementById('ficIndexDescWhat');
    var mapRowEl = document.getElementById('ficIndexDescMapRow');
    var mapEl = document.getElementById('ficIndexDescMap');
    var chartRowEl = document.getElementById('ficIndexDescChartRow');
    var chartEl = document.getElementById('ficIndexDescChart');
    if (!box || !labelEl || !whatEl || !mapEl) return;
    if (!state.selectedPredio || !state.mapLayerKind) {
        box.hidden = true;
        return;
    }
    var kind = String(state.mapLayerKind || '').toLowerCase();
    var parts = ficIndexDescriptionParts(kind);
    labelEl.textContent = ficLayerName(kind) + ':';
    whatEl.textContent = parts.what || '';
    if (parts.map && mapRowEl) {
        mapEl.textContent = parts.map;
        mapRowEl.hidden = false;
    } else if (mapRowEl) {
        mapRowEl.hidden = true;
    }
    if (chartRowEl && chartEl) {
        if (parts.chart && ficIndexHasChartSeries(kind)) {
            chartEl.textContent = parts.chart;
            chartRowEl.hidden = false;
        } else {
            chartRowEl.hidden = true;
        }
    }
    box.hidden = false;
}

function predioHasAnyLidarData(wid) {
    if (!wid) return false;
    var pcs = (state.metadata.drone || {}).pointclouds || {};
    var prefix = String(wid).toLowerCase() + '_';
    return Object.keys(pcs).some(function (stem) {
        return stem.indexOf(prefix) === 0 && pcs[stem];
    });
}

function predioHasLidarData(wid, periodKey) {
    if (!wid || !periodKey) return predioHasAnyLidarData(wid);
    var dm = state.metadata.drone || {};
    var pcs = dm.pointclouds || {};
    var stem = String(wid).toLowerCase() + '_' + String(periodKey || '');
    return !!pcs[stem];
}

/** Solo las capas que el predio elegido realmente tiene. */
function droneIndicesForSelect() {
    var raw = currentMeta().indices || {};
    if (isSatelliteSourceKey(state.selectedSource)) return ficSatOperativeIndices(raw);
    var wid = String(state.selectedPredio || '').toLowerCase();
    var rasters = currentMeta().rasters || {};
    var available = {};
    Object.keys(rasters).forEach(function (rk) {
        var r = rasters[rk];
        if (r && String(r.predio_id || '').toLowerCase() === wid) available[String(r.index).toLowerCase()] = true;
    });
    var indices = {};
    Object.keys(raw).forEach(function (k) {
        if (available[k.toLowerCase()]) indices[k] = raw[k];
    });
    if (predioHasAnyLidarData(wid)) indices.lidar = { label: 'LiDAR', visual_only: true };
    return indices;
}

/** Título flotante sobre el mapa dron (capa + vuelo o atributo LiDAR). */
function ficDroneMapTitleText() {
    if (state.selectedSource !== 'drone' || !state.selectedPredio) return '';
    var meta = currentMeta();
    var ixKind = String(state.mapLayerKind || 'ndvi').toLowerCase();
    var layerLab = ficLayerName(ixKind);
    if (ixKind === 'lidar') {
        var attrId = state.lidarAttribute || 'rgb';
        var attrs = meta.lidar_attributes || {};
        var attrLab = FicLidar3d.attrName(attrId);
        layerLab = 'Vista 3D · ' + attrLab;
    }
    var datePart = '';
    if (state.mapPeriodKey) {
        var per = (meta.periods || []).filter(function (p) { return p.key === state.mapPeriodKey; })[0];
        var fecha = ficFechaCorta(state.mapPeriodKey);
        datePart = fecha ? 'Vuelo ' + fecha : (per ? per.label : dronePeriodMetaLabel(state.mapPeriodKey));
    }
    if (datePart) return layerLab + ' · ' + datePart;
    return layerLab;
}

function ficSyncDroneMapTitle(overrideText) {
    try {
        var el = document.getElementById('ficDroneMapTitle');
        if (!el) return;
        var showDrone = state.selectedSource === 'drone' && !isSatSplitMode();
        if (!showDrone) {
            el.hidden = true;
            ficSyncMapNoteVisibility();
            return;
        }
        var strong = el.querySelector('strong');
        if (!strong) return;
        var text = (overrideText != null && overrideText !== '') ? overrideText : ficDroneMapTitleText();
        if (!text) {
            el.hidden = true;
            ficSyncMapNoteVisibility();
            return;
        }
        strong.textContent = text;
        el.hidden = false;
        ficSyncMapNoteVisibility();
    } catch (e0) {
        console.warn('ficSyncDroneMapTitle:', e0);
    }
}

function ficRefreshLidarView() {
    ficSyncLidarAttrPanelVisibility();
    state.lidarPointSizePx = 3.5;
    if (String(state.lidarAttribute || '').toLowerCase() === 'intensity') {
        state.lidarAttribute = 'rgb';
    }
    if (typeof FicLidar3d === 'undefined') return;
    if (!ficIsLidarAttrPanelActive()) {
        FicLidar3d.showView(false);
        if (typeof FicLidar3d.applyClassLegend === 'function') FicLidar3d.applyClassLegend(false);
        var rgbLegend = document.getElementById('lidarRgbLegend');
        if (rgbLegend) {
            rgbLegend.hidden = true;
            rgbLegend.style.display = 'none';
        }
        ficUpdateLidarAttrDescription();
        ficSyncDroneMapTitle();
        return;
    }
    ficUpdateLidarAttrDescription();
    FicLidar3d.populateLidarAttrSelect();
    ficUpdateLidarAttrDescription();
    FicLidar3d.updateView();
    ficSyncDroneMapTitle();
}

function refreshMapLayerState() {
    var mapIndexSel = document.getElementById('mapIndex');
    if (!mapIndexSel) return;
    var wid = state.selectedPredio;
    var prevPeriod = state.mapPeriodKey;
    var prevKind = state.mapLayerKind;
    var indices = droneIndicesForSelect();
    var idxKeys = Object.keys(indices);
    var seen = {};
    mapIndexSel.innerHTML = '';
    idxKeys.forEach(function (key) {
        var kLow = String(key).toLowerCase();
        if (seen[kLow]) return;
        seen[kLow] = true;
        var opt = document.createElement('option');
        opt.value = key;
        opt.textContent = indices[key].label || key.toUpperCase();
        mapIndexSel.appendChild(opt);
    });
    if (!idxKeys.length) {
        state.mapLayerKind = state.mapLayerKind || 'ndvi';
        if (state.selectedPredio) {
            state.mapPeriodKey = resolveMapPeriodKeyForContext(
                state.selectedPredio, state.mapLayerKind, prevPeriod
            );
            if (state.selectedSource === 'drone') ensureDroneMapPeriodKey(state.mapLayerKind);
        } else {
            state.mapPeriodKey = null;
        }
        updateMapLayerHint();
        ficSyncLidarAttrPanelVisibility();
        ficRefreshLidarView();
        ficSyncBottomTimeseriesChrome();
        return;
    }
    if (idxKeys.indexOf(state.mapLayerKind) < 0) {
        if (isSatelliteSourceKey(state.selectedSource)) {
            var upperKind = String(state.mapLayerKind || '').toUpperCase();
            if (idxKeys.indexOf(upperKind) >= 0) state.mapLayerKind = upperKind;
        }
        if (idxKeys.indexOf(state.mapLayerKind) < 0) {
        if (state.selectedSource === 'drone' && idxKeys.indexOf('ndvi') >= 0) state.mapLayerKind = 'ndvi';
        else if (idxKeys.indexOf('rgb') >= 0 && state.selectedSource === 'drone') state.mapLayerKind = 'rgb';
        else if (idxKeys.indexOf('NDVI') >= 0) state.mapLayerKind = 'NDVI';
        else if (idxKeys.indexOf('ndvi') >= 0) state.mapLayerKind = 'ndvi';
        else state.mapLayerKind = idxKeys[0];
        }
    }
    mapIndexSel.value = state.mapLayerKind;

    if (!mapIndexSelectBound) {
        mapIndexSelectBound = true;
        mapIndexSel.addEventListener('change', function () {
            state.mapLayerKind = mapIndexSel.value;
            state._lastMapFitContextKey = null;
            if (state.selectedPredio) {
                state.mapPeriodKey = resolveMapPeriodKeyForContext(
                    state.selectedPredio,
                    state.mapLayerKind,
                    state.mapPeriodKey
                );
                if (state.selectedSource === 'drone') ensureDroneMapPeriodKey(state.mapLayerKind);
            } else {
                state.mapPeriodKey = null;
            }
            ficSyncLidarAttrPanelVisibility();
            updateMapLayerHint();
            ficSyncBottomTimeseriesChrome();
            var isLidar = state.selectedSource === 'drone' &&
                String(state.mapLayerKind || '').toLowerCase() === 'lidar';
            if (isSatSplitMode()) {
                ensureSatMapPeriodHasRaster();
                state._satOverlaySig = null;
                state._satMapFitSig = null;
                updateSatSplitOverlays();
                updateSatChartDock(true);
            } else {
                ficRefreshMainMapOverlays({ forceFit: true });
            }
            ficEnsureDroneOpacityControl();
            if (isLidar) ficRefreshLidarView();
            else if (typeof FicLidar3d !== 'undefined') FicLidar3d.showView(false);
        });
    }

    var wid2 = state.selectedPredio;
    if (!wid2) {
        state.mapPeriodKey = null;
    } else {
        state.mapPeriodKey = resolveMapPeriodKeyForContext(wid2, state.mapLayerKind, prevPeriod);
        if (state.selectedSource === 'drone') ensureDroneMapPeriodKey(state.mapLayerKind);
    }
    if (prevPeriod !== state.mapPeriodKey || prevKind !== state.mapLayerKind) {
        state._lastMapFitContextKey = null;
    }
    updateMapLayerHint();
    ficEnsureDroneOpacityControl();
    ficSyncLidarAttrPanelVisibility();
    ficRefreshLidarView();
    ficSyncMapChromeInset();
    ficSyncBottomTimeseriesChrome();
}

function buildSelectors() {
    applyAuthSessionToUi();
    syncAgricultorPickBlockVisibility();

    if (needsAgricultorSelector()) {
        var agSel = document.getElementById('ficAgricultorSelect');
        var agNames = agricultorNamesInAdvisorPortfolio();
        if (agSel) {
            agSel.innerHTML = '';
            agNames.forEach(function (n) {
                var opt = document.createElement('option');
                opt.value = n;
                opt.textContent = n;
                agSel.appendChild(opt);
            });
            if (!state.selectedAgricultorName || agNames.indexOf(state.selectedAgricultorName) < 0) {
                state.selectedAgricultorName = agNames[0] || null;
            }
            agSel.value = state.selectedAgricultorName || '';
            if (!agSel.dataset.ficBound) {
                agSel.dataset.ficBound = '1';
                agSel.addEventListener('change', function () {
                    state.selectedAgricultorName = agSel.value || null;
                    void applyCuartelSelection('');
                });
            }
        }
    } else if (state.authSession && state.authSession.rol === 'agricultor') {
        state.selectedAgricultorName = state.authSession.nombre;
        var agBlockAg = document.getElementById('ficAgricultorPickBlock');
        if (agBlockAg) agBlockAg.hidden = true;
    } else {
        state.selectedAgricultorName = null;
    }

    syncSelectionFromContext();
    syncAgricultorPickBlockVisibility();
    buildCuartelSelect();
    refreshMapLayerState();
    updateWelcomeBanner();
}

function renderAll(opts) {
    opts = opts || {};
    ficSyncLidarAttrPanelVisibility();
    ficSyncMapChromeInset();
    applySatSplitVisibility();
    ficSyncMapNoteVisibility();
    ficSyncMetricsChartChrome(false);
    ficRefreshMainMapOverlays({ forceFit: !!(opts && opts.forceMapRefresh) });
    updateWelcomeBanner();
    ficSyncMetricsChartChrome(false);
    ficSyncMapChromeInset();
}

var aoiLayerSat = null;

function ficGetCuartelFeature(cid) {
    var id = ficTrim(cid);
    if (!id) return null;
    var fc = ficCurrentAoiGeojson();
    if (!fc || !fc.features) return null;
    for (var fi = 0; fi < fc.features.length; fi++) {
        var feat = fc.features[fi];
        if (ficTrim((feat.properties || {}).id_cuartel || '') === id) return feat;
    }
    return null;
}

function ficCuartelIdsForClip() {
    var cid = ficTrim(state.selectedCuartel || '');
    if (cid) return [cid];
    var wid = ficTrim(state.selectedPredio || '');
    if (!wid) return [];
    var ids = cuartelesForPredio(wid);
    if (ids.length) return ids;
    return ficDroneCuartelIdsForTimeseries(wid);
}

function ficBoundsFromCuartelFeature(cid) {
    var feat = ficGetCuartelFeature(cid);
    if (!feat) return null;
    var layer = L.geoJSON(feat);
    var b = layer.getBounds();
    return b && b.isValid() ? b : null;
}

/** Esquinas [[S,W],[N,E]] para encuadrar el mapa: cuarteles visibles ∩ ráster (si hay). */
function ficBoundsCornersForSelection(rasterCorners) {
    var cids = ficCuartelIdsForClip();
    var cuBounds = null;
    cids.forEach(function (cid) {
        var b = ficBoundsFromCuartelFeature(cid);
        if (!b || !b.isValid()) return;
        if (!cuBounds) cuBounds = L.latLngBounds(b.getSouthWest(), b.getNorthEast());
        else cuBounds.extend(b);
    });
    if (cuBounds && cuBounds.isValid()) {
        var cuCorners = [
            [cuBounds.getSouth(), cuBounds.getWest()],
            [cuBounds.getNorth(), cuBounds.getEast()]
        ];
        if (!rasterCorners || !leafletBoundsCornersValid(rasterCorners)) {
            return cuCorners;
        }
        var rSouth = rasterCorners[0][0];
        var rWest = rasterCorners[0][1];
        var rNorth = rasterCorners[1][0];
        var rEast = rasterCorners[1][1];
        var south = Math.max(rSouth, cuCorners[0][0]);
        var west = Math.max(rWest, cuCorners[0][1]);
        var north = Math.min(rNorth, cuCorners[1][0]);
        var east = Math.min(rEast, cuCorners[1][1]);
        if (south < north && west < east) {
            return [[south, west], [north, east]];
        }
        return cuCorners;
    }
    return rasterCorners;
}

function ficAoiFeaturePassesCuartelFilter(feature) {
    var cid = ficTrim((feature.properties || {}).id_cuartel || '');
    if (!cid) return true;
    var sel = ficTrim(state.selectedCuartel || '');
    if (sel) return cid === sel;
    return true;
}

var _ficRasterClipMapsBound = { main: false, sat: false };

function ficEnsureRasterClipMapListeners(map, key) {
    if (!map || _ficRasterClipMapsBound[key]) return;
    _ficRasterClipMapsBound[key] = true;
    map.on('zoom viewresize move zoomanim', function () {
        ficScheduleRasterCuartelClips();
    });
    map.on('moveend zoomend', function () {
        ficSyncRasterCuartelClips(true);
    });
}

function ficGeometryExteriorRings(geom) {
    if (!geom) return [];
    if (geom.type === 'Polygon') {
        var ring = geom.coordinates && geom.coordinates[0];
        return ring && ring.length >= 4 ? [ring] : [];
    }
    if (geom.type === 'MultiPolygon') {
        var rings = [];
        (geom.coordinates || []).forEach(function (poly) {
            var r = poly && poly[0];
            if (r && r.length >= 4) rings.push(r);
        });
        return rings;
    }
    return [];
}

/** Anillo del cuartel en coordenadas locales (px) del elemento ``img`` del overlay. */
function ficLatLngRingToOverlayLocalPoints(ring, overlay, map) {
    var el = overlay && overlay.getElement && overlay.getElement();
    if (!el || !ring || !ring.length || !overlay.getBounds) return [];
    var bounds = overlay.getBounds();
    if (!bounds || !bounds.isValid()) return [];
    var nw = map.latLngToLayerPoint(bounds.getNorthWest());
    var se = map.latLngToLayerPoint(bounds.getSouthEast());
    var w = el.offsetWidth || 1;
    var h = el.offsetHeight || 1;
    var dx = se.x - nw.x;
    var dy = se.y - nw.y;
    if (Math.abs(dx) < 1e-9) dx = 1e-9;
    if (Math.abs(dy) < 1e-9) dy = 1e-9;
    return ring.map(function (c) {
        var lp = map.latLngToLayerPoint(L.latLng(c[1], c[0]));
        return L.point((lp.x - nw.x) / dx * w, (lp.y - nw.y) / dy * h);
    });
}

function ficLocalRingsToClipPath(ringsLocal, w, h) {
    if (!ringsLocal || !ringsLocal.length) return '';
    if (ringsLocal.length === 1) {
        return ficLocalPointsToClipPath(ringsLocal[0], w, h);
    }
    var parts = [];
    ringsLocal.forEach(function (points) {
        if (!points || points.length < 3) return;
        parts.push('M ' + points.map(function (p) {
            return Math.round(p.x) + ' ' + Math.round(p.y);
        }).join(' L ') + ' Z');
    });
    return parts.length ? 'path("' + parts.join(' ') + '")' : '';
}

function ficLocalPointsToClipPath(points, w, h) {
    if (!points || points.length < 3) return '';
    var width = w != null && isFinite(w) ? w : null;
    var height = h != null && isFinite(h) ? h : null;
    var inside = 0;
    for (var i = 0; i < points.length; i++) {
        var px = points[i].x;
        var py = points[i].y;
        if (width != null && height != null) {
            if (px >= -4 && px <= width + 4 && py >= -4 && py <= height + 4) inside++;
        }
    }
    if (width != null && height != null && inside < 3) return '';
    return 'polygon(' + points.map(function (p) {
        return Math.round(p.x) + 'px ' + Math.round(p.y) + 'px';
    }).join(', ') + ')';
}

function ficHideRasterOverlayPending(overlay) {
    if (!overlay) return;
    if (overlay === satOverlayLeft || overlay === satOverlayRight) return;
    overlay._ficClipPending = true;
    if (overlay.setOpacity) overlay.setOpacity(0);
    var el = overlay.getElement && overlay.getElement();
    if (el) {
        el.style.visibility = 'hidden';
        el.style.clipPath = 'inset(100%)';
    }
}

function ficRevealRasterOverlay(overlay) {
    if (!overlay) return;
    overlay._ficClipPending = false;
    var op = overlay._ficTargetOpacity != null ? overlay._ficTargetOpacity : 0.85;
    if (overlay.setOpacity) overlay.setOpacity(op);
    var el = overlay.getElement && overlay.getElement();
    if (el) {
        el.style.visibility = '';
        el.style.opacity = String(op);
        if (el.style.clipPath === 'inset(100%)') el.style.clipPath = '';
    }
}

function ficOverlayImageReady(el) {
    if (!el) return false;
    var img = el.tagName === 'IMG' ? el : el.querySelector('img');
    if (img && (!img.complete || !img.naturalWidth)) return false;
    if ((el.offsetWidth || 0) >= 8 && (el.offsetHeight || 0) >= 8) return true;
    return !!(img && img.complete && img.naturalWidth > 0);
}

function ficForceRevealLoadedOverlay(overlay) {
    if (!overlay) return;
    var el = overlay.getElement && overlay.getElement();
    if (!el || !ficOverlayImageReady(el)) return;
    if (!overlay._ficClipPending && el.style.visibility !== 'hidden' && el.style.clipPath !== 'inset(100%)') return;
    ficRevealRasterOverlay(overlay);
}

function ficApplyCuartelClipToOverlay(overlay, map, opts) {
    opts = opts || {};
    var el = overlay && overlay.getElement && overlay.getElement();
    if (!el || !map) return false;
    var cids = opts.cuartelIds != null ? opts.cuartelIds : ficCuartelIdsForClip();
    if (!cids.length) {
        el.style.clipPath = opts.fallbackClip || '';
        return ficOverlayImageReady(el);
    }
    if (!ficOverlayImageReady(el)) {
        if (!opts.noHide) ficHideRasterOverlayPending(overlay);
        var imgWait = el.tagName === 'IMG' ? el : el.querySelector('img');
        if (imgWait && !imgWait.complete) {
            imgWait.addEventListener('load', function () {
                ficScheduleRasterCuartelClips();
            }, { once: true });
        } else {
            setTimeout(function () { ficScheduleRasterCuartelClips(); }, 80);
        }
        return false;
    }
    var ringsLocal = [];
    cids.forEach(function (cuCid) {
        var feat = ficGetCuartelFeature(cuCid);
        ficGeometryExteriorRings(feat && feat.geometry).forEach(function (ring) {
            var pts = ficLatLngRingToOverlayLocalPoints(ring, overlay, map);
            if (pts.length >= 3) ringsLocal.push(pts);
        });
    });
    if (!ringsLocal.length) {
        el.style.clipPath = opts.fallbackClip || '';
        return true;
    }
    var elW = el.offsetWidth || 0;
    var elH = el.offsetHeight || 0;
    if (elW < 8 || elH < 8) {
        return false;
    }
    var cp = ficLocalRingsToClipPath(ringsLocal, elW, elH);
    el.style.clipPath = cp || (opts.fallbackClip || '');
    return ficOverlayImageReady(el);
}

function ficSyncRasterCuartelClips(retryPass) {
    if (mapaSat && isSatSplitMode()) {
        applySatSwipeClip();
    } else {
        [satOverlayLeft, satOverlayRight].forEach(function (ov) {
            if (!ov || !ov.getElement) return;
            ficClearRasterSwipeMask(ov.getElement());
        });
    }
    if (mapa) {
        [rasterOverlay, rasterDroneRgb, rasterDroneIndex].forEach(function (ov) {
            if (!ov) return;
            if (ficApplyCuartelClipToOverlay(ov, mapa)) {
                ficRevealRasterOverlay(ov);
            } else if (ficOverlayImageReady(ov.getElement && ov.getElement())) {
                var elF = ov.getElement();
                if (elF) elF.style.clipPath = '';
                ficRevealRasterOverlay(ov);
            } else {
                ficHideRasterOverlayPending(ov);
            }
        });
    }
    [rasterOverlay, rasterDroneRgb, rasterDroneIndex].forEach(function (ov) {
        ficForceRevealLoadedOverlay(ov);
    });
    if (!retryPass && !isSatSplitMode()) {
        var needRetry = false;
        [rasterOverlay, rasterDroneRgb, rasterDroneIndex].forEach(function (ov) {
            if (!ov || !ov.getElement) return;
            var el = ov.getElement();
            if (el && !ficOverlayImageReady(el)) needRetry = true;
        });
        if (needRetry && _ficClipRetryCount < 8) {
            _ficClipRetryCount += 1;
            var retryDelay = _ficClipRetryCount <= 2 ? 120 : 280;
            setTimeout(function () { ficSyncRasterCuartelClips(true); }, retryDelay);
        } else if (!needRetry) {
            _ficClipRetryCount = 0;
        }
    }
}

function _buildAoiLayer(targetMap, idCol, paneName) {
    var aoiFc = ficCurrentAoiGeojson();
    if (!aoiFc || !targetMap) return null;
    var widSel = String(state.selectedPredio || '').toLowerCase();
    var gjOpts = {
        coordsToLatLng: function (coords) {
            return L.latLng(coords[1], coords[0]);
        },
        filter: function (feature) {
            var cid = ficTrim((feature.properties || {}).id_cuartel || '');
            if (!cid) return false;
            if (!ficAoiFeaturePassesCuartelFilter(feature)) return false;
            if (!widSel) return true;
            var widFeat = ficTrim((feature.properties || {}).predio_id || '').toLowerCase();
            if (widFeat) return widFeat === widSel;
            return ficPredioForCuartel(cid) === widSel;
        },
        style: function (feature) {
            var cidVis = ficTrim((feature.properties || {}).id_cuartel || '');
            var color = currentSource().color || '#1d6b4a';
            var selCid = ficTrim(state.selectedCuartel || '');
            var isSel = !!selCid && cidVis === selCid;
            if (state.selectedSource !== 'drone') {
                var widVis = ficPredioForCuartel(cidVis);
                if (!(widVis && widVis === widSel)) {
                    return { color: '#b0bab4', weight: 1, fillColor: '#b0bab4', fillOpacity: 0, dashArray: '4 6', opacity: 0.35, interactive: false };
                }
            }
            // Con un cuartel elegido, los demás quedan tenues para que se note cuál se está mirando.
            return {
                color: isSel ? '#ffffff' : color,
                weight: isSel ? 3.5 : 2,
                opacity: selCid && !isSel ? 0.55 : 0.95,
                fillColor: color,
                fillOpacity: isSel ? 0.04 : (selCid ? 0.02 : 0.06),
                dashArray: '',
                interactive: true,
                className: 'fic-cuartel-shape'
            };
        },
        onEachFeature: function (feature, layer) {
            var cid = ficTrim((feature.properties || {}).id_cuartel || '');
            if (cid) {
                var elegido = ficTrim(state.selectedCuartel || '') === cid;
                layer.bindTooltip(
                    '<b>' + ficEscapeHtml(cuartelDisplayLabel(cid)) + '</b><br>' +
                    (elegido ? 'Toca otra vez para ver todo el predio' : 'Toca para ver solo este cuartel'),
                    { sticky: true, direction: 'top', opacity: 0.96, className: 'fic-cuartel-tip' }
                );
                layer.on('mouseover', function () {
                    if (layer.setStyle) layer.setStyle({ weight: 4, opacity: 1 });
                });
                layer.on('mouseout', function () {
                    if (aoiLayerSat && aoiLayerSat.hasLayer(layer)) aoiLayerSat.resetStyle(layer);
                    else if (aoiLayer && aoiLayer.hasLayer(layer)) aoiLayer.resetStyle(layer);
                });
                layer.on('click', function (ev) {
                    if (ev && ev.originalEvent) L.DomEvent.stop(ev.originalEvent);
                    ficPickCuartelFromMap(cid);
                });
                return;
            }
            const wid = String((feature.properties || {})[idCol] || '').toLowerCase();
            const info = currentMeta().predios[wid] || {};
            const name = info.name || feature.properties.nombre || wid;
            const html = buildPolygonTooltipHtml(wid, name, info);
            layer.bindTooltip(html, { sticky: true, opacity: 0.95 });
        },
    };
    if (paneName) gjOpts.pane = paneName;
    return L.geoJSON(aoiFc, gjOpts).addTo(targetMap);
}

function renderAOI() {
    const idCol = 'id_cuartel';
    if (isSatSplitMode()) {
        if (aoiLayerSat && mapaSat) { mapaSat.removeLayer(aoiLayerSat); aoiLayerSat = null; }
        if (mapaSat) {
            aoiLayerSat = _buildAoiLayer(mapaSat, idCol, 'ficSatAoiPane');
            if (aoiLayerSat) aoiLayerSat.bringToFront();
        }
        return;
    }
    if (aoiLayer) { mapa.removeLayer(aoiLayer); aoiLayer = null; }
    if (!ficCurrentAoiGeojson() || !mapa) return;
    aoiLayer = _buildAoiLayer(mapa, idCol, 'ficCuartelPane');
    if (aoiLayer) aoiLayer.bringToFront();
}

function updateMapOverlay() {
    if (!mapa) return;
    ficClearMainMapRasterOverlays();
    const note = document.getElementById('mapNote');
    const colorbar = document.getElementById('colorbarBox');
    colorbar.style.display = 'none';
    if (state.selectedSource === 'drone' && state.mapLayerKind === 'lidar') {
        renderAOI();
        ficEnsureMainMapBasemapForRaster(false);
        if (!state.selectedPredio) {
            ficSyncDroneMapTitle('Elige un predio');
            ficRefreshLidarView();
            return;
        }
        if (!state.mapPeriodKey) {
            ensureDroneMapPeriodKey('lidar');
        }
        if (!state.mapPeriodKey) {
            ficSyncDroneMapTitle(ficDroneUnavailableMessage('lidar', null));
            ficRefreshLidarView();
            return;
        }
        if (!predioHasLidarData(state.selectedPredio, state.mapPeriodKey)) {
            ficSyncDroneMapTitle(ficDroneUnavailableMessage('lidar', state.mapPeriodKey));
            if (typeof FicLidar3d !== 'undefined') FicLidar3d.showView(false);
            ficRefreshLidarView();
            return;
        }
        ficSyncDroneMapTitle('Cargando vista 3D…');
        ficRefreshLidarView();
        return;
    }
    if (typeof FicLidar3d !== 'undefined') {
        FicLidar3d.showView(false);
        FicLidar3d.applyClassLegend(false);
    }
    ficSyncLidarAttrPanelVisibility();
    var rgbLegend = document.getElementById('lidarRgbLegend');
    if (rgbLegend) {
        rgbLegend.hidden = true;
        rgbLegend.style.display = 'none';
    }
    if (!state.selectedPredio) {
        state._lastMapFitContextKey = null;
        if (state.selectedSource === 'drone') {
            ficSyncDroneMapTitle();
        } else {
            note.textContent = needsAgricultorSelector()
                ? 'No hay agricultor seleccionado.'
                : 'Elige un cuartel.';
        }
        ficEnsureMainMapBasemapForRaster(false);
        return;
    }
    if (!currentSource().has_data) {
        if (state.selectedSource === 'drone') {
            ficSyncDroneMapTitle('Sin datos de dron');
        } else {
            note.textContent = 'Esta fuente aún no tiene mapas listos.';
        }
        ficEnsureMainMapBasemapForRaster(false);
        fitMapToPredioAOI();
        return;
    }
    if (!state.mapPeriodKey) {
        if (state.selectedSource === 'drone') {
            ficSyncDroneMapTitle(ficDroneUnavailableMessage(state.mapLayerKind, null));
        } else {
            note.textContent = 'No hay imagen disponible para la capa ' + String(selectedIndex()).toUpperCase() + ' en este predio en las fechas que tenemos cargadas.';
        }
        ficEnsureMainMapBasemapForRaster(false);
        fitMapToPredioAOI();
        return;
    }
    var meta = currentMeta();
    var isDrone = state.selectedSource === 'drone';
    var period = selectedPeriod();
    var wid = String(state.selectedPredio);
    var rkBase = (wid + '_' + period + '_').toLowerCase();
    var ixKind = String(state.mapLayerKind || 'ndvi').toLowerCase();

    function pickRaster(indexKey) {
        var k = rkBase + String(indexKey).toLowerCase();
        return meta.rasters && meta.rasters[k] ? meta.rasters[k] : null;
    }

    var raster = pickRaster(selectedIndex());
    if (!raster && !isDrone && period) {
        raster = satFindRaster(wid, period, selectedIndex());
    }
    if (!raster) {
        if (isDrone) {
            ficSyncDroneMapTitle(ficDroneUnavailableMessage(ixKind, state.mapPeriodKey));
        } else {
            note.textContent = 'No hay capa ' + String(selectedIndex()).toUpperCase() + ' para este predio. Prueba otra opción en el desplegable.';
        }
        ficEnsureMainMapBasemapForRaster(false);
        fitMapToPredioAOI();
        return;
    }

    var cornerBounds = normalizeLeafletCornerPairs(raster.visual.bounds);
    if (!leafletBoundsCornersValid(cornerBounds)) {
        var u = unionRasterBoundsForPredio(meta, state.selectedPredio);
        if (u && u.isValid()) {
            cornerBounds = [[u.getSouth(), u.getWest()], [u.getNorth(), u.getEast()]];
        }
    }
    if (!leafletBoundsCornersValid(cornerBounds)) {
        if (isDrone) {
            ficSyncDroneMapTitle('No se pudo alinear la ortofoto');
        } else {
            note.textContent = 'Esta vista no puede alinearse bien en el mapa. Prueba otra capa o avisa al equipo de soporte.';
        }
        ficEnsureMainMapBasemapForRaster(false);
        fitMapToPredioAOI();
        return;
    }

    var ctxKey = mapFitContextKey();
    var skipRasterFit = state._lastMapFitContextKey === ctxKey;

    function addImageOverlayFromRaster(r, opacity, className, boundsOverride) {
        var p = r.visual.path;
        var b = normalizeLeafletCornerPairs(boundsOverride || r.visual.bounds);
        var llb = boundsLatLngBoundsFromCorners(b);
        if (!llb) return null;
        var op = opacity != null ? opacity : (r.visual.opacity != null ? r.visual.opacity : 0.9);
        var ov = L.imageOverlay(BASE + '/' + p, llb, {
            opacity: 0,
            className: (className || '') + ' fic-raster-overlay',
            interactive: false,
            crossOrigin: true
        }).addTo(mapa);
        ov._ficTargetOpacity = op;
        ov._ficClipPending = true;
        ov.on('load', function () { ficScheduleRasterCuartelClips(); });
        ficBindRasterOverlayRecovery(ov, mapa);
        var el0 = ov.getElement && ov.getElement();
        if (el0) {
            el0.style.visibility = 'hidden';
            el0.style.clipPath = 'inset(100%)';
            var img0 = el0.tagName === 'IMG' ? el0 : el0.querySelector('img');
            if (img0 && img0.complete) {
                requestAnimationFrame(function () { ficScheduleRasterCuartelClips(); });
            }
        }
        return ov;
    }

    if (isDrone && (ixKind === 'ndvi' || ixKind === 'ndwi')) {
        var rgbR = pickRaster('rgb');
        var ixR = pickRaster(ixKind);
        if (rgbR && ixR && rgbR.visual && ixR.visual) {
            var rgbClass = rgbR.visual.render_mode === 'smooth' ? '' : 'preview-raster';
            var ixClass = ixR.visual.render_mode === 'smooth' ? '' : 'preview-raster';
            var rgbBounds = normalizeLeafletCornerPairs(rgbR.visual.bounds || cornerBounds);
            var ixBounds = normalizeLeafletCornerPairs(ixR.visual.bounds || cornerBounds);
            rasterDroneRgb = addImageOverlayFromRaster(rgbR, 1, rgbClass, rgbBounds);
            rasterDroneIndex = addImageOverlayFromRaster(ixR, state.droneIndexOpacity, ixClass, ixBounds);
        } else if (ixR && ixR.visual) {
            var imgClass = ixR.visual.render_mode === 'smooth' ? '' : 'preview-raster';
            rasterDroneIndex = addImageOverlayFromRaster(ixR, ixR.index === 'rgb' ? 1 : (ixR.visual.opacity != null ? ixR.visual.opacity : 0.9), imgClass);
        } else if (rgbR && rgbR.visual) {
            var rgbClass2 = rgbR.visual.render_mode === 'smooth' ? '' : 'preview-raster';
            rasterDroneRgb = addImageOverlayFromRaster(rgbR, 1, rgbClass2);
        } else {
            ficSyncDroneMapTitle('Sin ortofoto para esta combinación');
            ficEnsureMainMapBasemapForRaster(false);
            fitMapToPredioAOI();
            return;
        }
    } else if (isDrone) {
        var imgClass = raster.visual.render_mode === 'smooth' ? '' : 'preview-raster';
        var overlayOpacity = raster.index === 'rgb'
            ? 1
            : (raster.visual.opacity != null ? raster.visual.opacity : 0.9);
        rasterOverlay = addImageOverlayFromRaster(raster, overlayOpacity, imgClass);
    } else {
        var idxLab = (meta.indices[state.mapLayerKind] && meta.indices[state.mapLayerKind].label)
            || String(state.mapLayerKind || selectedIndex()).toUpperCase();
        var per = (meta.periods || []).filter(function (p) { return p.key === state.mapPeriodKey; })[0];
        var perLab = per ? per.label : String(selectedPeriod() || '');
        note.textContent = perLab ? (idxLab + ' · ' + perLab) : idxLab;
        var imgClassSat = raster.visual.render_mode === 'smooth' ? '' : 'preview-raster';
        var opSat = raster.index === 'rgb'
            ? 1
            : (raster.visual.opacity != null ? raster.visual.opacity : 0.9);
        rasterOverlay = addImageOverlayFromRaster(raster, opSat, imgClassSat);
    }

    ficEnsureMainMapBasemapForRaster(true);

    if (!skipRasterFit) {
        var fitCorners = ficBoundsCornersForSelection(cornerBounds);
        mapa.fitBounds(fitCorners, ficMainMapRasterFitBoundsOpts());
        state._lastMapFitContextKey = ctxKey;
    }

    renderAOI();
    ficScheduleRasterCuartelClips();

    if (isDrone && (ixKind === 'ndvi' || ixKind === 'ndwi')) {
        ficApplyColorbar(meta, ixKind);
    } else if (isDrone && ixKind === 'thermal') {
        ficApplyDroneThermalLegend(raster);
    } else {
        ficApplyColorbar(meta, selectedIndex());
    }

    if (isDrone) {
        ficSyncDroneMapTitle();
    } else {
        ficSyncMapNoteVisibility();
    }
    ficUpdateIndexDescription();
}

function fmtHa(value) { return value === null || value === undefined ? '—' : Number(value).toFixed(1) + ' ha'; }

/** Código de predio para la UI (nomenclatura imágenes dron / S2). */
function predioCodeLabel(wetlandId) {
    const w = String(wetlandId || '').toLowerCase();
    const meta = (state.metadata.drone && state.metadata.drone.predios && state.metadata.drone.predios[w]) ||
        (state.metadata.sentinel2 && state.metadata.sentinel2.predios && state.metadata.sentinel2.predios[w]) ||
        null;
    if (meta && meta.drone_code) return String(meta.drone_code).toUpperCase();
    const legacy = {
        la_greda: 'M3M_GRE',
        las_palmas: 'M3M_PAL',
        santa_adela: 'M3M_SAD'
    };
    if (legacy[w]) return legacy[w];
    if (w === 'nog') return 'NOG';
    const gm = /^g(\d+)$/.exec(w);
    if (gm) return 'G' + gm[1];
    if (w === 'lote_demo') return 'Demo';
    return String(wetlandId || '').toUpperCase();
}

/** En AOI FIC la latitud (~32°S) tiene menor |valor| que la longitud (~70°W). */
function leafletCornerPairLooksLikeLatLng(pair) {
    if (!pair || pair.length < 2) return false;
    return Math.abs(pair[0]) <= 45 && Math.abs(pair[1]) >= 45;
}

/** Corrige ``[[lat,lng],[lat,lng]]`` si vienen invertidos y normaliza SW/NE. */
function normalizeLeafletCornerPairs(cornerPairs) {
    if (!cornerPairs || cornerPairs.length !== 2) return cornerPairs;
    var c0 = cornerPairs[0].slice();
    var c1 = cornerPairs[1].slice();
    if (!leafletCornerPairLooksLikeLatLng(c0)) {
        c0 = [c0[1], c0[0]];
        c1 = [c1[1], c1[0]];
    }
    var south = Math.min(c0[0], c1[0]);
    var north = Math.max(c0[0], c1[0]);
    var west = Math.min(c0[1], c1[1]);
    var east = Math.max(c0[1], c1[1]);
    return [[south, west], [north, east]];
}

/** Leaflet espera ``[[south, west], [north, east]]`` en grados. Rechaza bounds antiguos en metros (CRS proyectado). */
function leafletBoundsCornersValid(cornerPairs) {
    var norm = normalizeLeafletCornerPairs(cornerPairs);
    if (!norm || norm.length !== 2) return false;
    var sw = norm[0], ne = norm[1];
    if (!sw || !ne || sw.length < 2 || ne.length < 2) return false;
    if (!leafletCornerPairLooksLikeLatLng(sw) || !leafletCornerPairLooksLikeLatLng(ne)) return false;
    if (Math.abs(sw[0]) > 90 || Math.abs(ne[0]) > 90) return false;
    if (Math.abs(sw[1]) > 180 || Math.abs(ne[1]) > 180) return false;
    if (ne[0] <= sw[0] || ne[1] <= sw[1]) return false;
    return true;
}

function boundsLatLngBoundsFromCorners(cornerPairs) {
    if (!leafletBoundsCornersValid(cornerPairs)) return null;
    var norm = normalizeLeafletCornerPairs(cornerPairs);
    try {
        return L.latLngBounds(
            L.latLng(norm[0][0], norm[0][1]),
            L.latLng(norm[1][0], norm[1][1])
        );
    } catch (e) {
        return null;
    }
}

/** Envuelve extents de ráster en metadata por predio (zoom al vuelo real, no repetir AOI demo). */
function unionRasterBoundsForPredio(meta, wetlandId) {
    var rz = meta.rasters || {};
    var want = String(wetlandId || '').toLowerCase();
    var acc = null;
    Object.keys(rz).forEach(function (rk) {
        var r = rz[rk];
        if (!r || String(r.predio_id || '').toLowerCase() !== want) return;
        var lb = boundsLatLngBoundsFromCorners(r.visual && r.visual.bounds);
        if (!lb || !lb.isValid()) return;
        acc = acc ? acc.extend(lb) : lb;
    });
    return acc;
}

/** Si no hay WebP o bounds corruptos: zoom a la huella agregada de los GeoTIFF; si no, al AOI del GeoJSON maestro. */
function fitMapToPredioAOI() {
    if (!mapa || !state.selectedPredio) return;
    state._lastMapFitContextKey = null;
    var fromRasters = unionRasterBoundsForPredio(currentMeta(), state.selectedPredio);
    if (fromRasters && fromRasters.isValid()) {
        mapa.fitBounds(fromRasters.pad(0.06), ficMainMapRasterFitBoundsOpts());
        return;
    }
    if (!state.aoi) return;
    const wantWid = String(state.selectedPredio || '').toLowerCase();
    const wantCid = ficTrim(state.selectedCuartel || '');
    if (wantCid) {
        const features = (state.aoi.features || []);
        for (var ci = 0; ci < features.length; ci++) {
            var cf = features[ci];
            if (ficTrim((cf.properties || {}).id_cuartel || '') !== wantCid) continue;
            var layerC = L.geoJSON(cf);
            var bC = layerC.getBounds();
            if (bC.isValid()) {
                mapa.fitBounds(bC.pad(0.12), ficMainMapRasterFitBoundsOpts());
                return;
            }
        }
    }
    const idCol = 'id_cuartel';
    const features = (state.aoi.features || []);
    var fitBounds = null;
    for (var i = 0; i < features.length; i++) {
        var f = features[i];
        var cid = ficTrim((f.properties || {}).id_cuartel || '');
        if (cid) {
            if (ficPredioForCuartel(cid) !== wantWid) continue;
        } else {
            var wid = String((f.properties || {})[idCol] || '').toLowerCase();
            if (wid !== wantWid) continue;
        }
        var layer = L.geoJSON(f);
        var b = layer.getBounds();
        if (b.isValid()) fitBounds = fitBounds ? fitBounds.extend(b) : b;
    }
    if (fitBounds && fitBounds.isValid()) mapa.fitBounds(fitBounds.pad(0.18), ficMainMapRasterFitBoundsOpts());
}

window.ficRefreshMapOverlay = updateMapOverlay;
window.ficRefreshMainMapOverlays = ficRefreshMainMapOverlays;
window.ficApplyLidarLegends = ficApplyLidarLegends;
window.ficIsLidarAttrPanelActive = ficIsLidarAttrPanelActive;
window.ficSyncDroneMapTitle = ficSyncDroneMapTitle;
window.ficDroneUnavailableMessage = ficDroneUnavailableMessage;
window.ficUpdateLidarAttrDescription = ficUpdateLidarAttrDescription;
window.ficGetCuartelFeature = ficGetCuartelFeature;
window.ficCuartelIdsForClip = ficCuartelIdsForClip;
