/** Pantalla «Subir vuelos de dron»: lista los vuelos del NAS y los publica en el mapa. */
(function () {
    'use strict';

    var MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
        'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var SENSOR = {
        M3M: 'Foto y salud del cultivo',
        M3T: 'Temperatura',
        ZL2: 'Vista 3D (LiDAR)'
    };
    var LAYER = { ndvi: 'vigor', ndwi: 'agua', ndci: 'clorofila', rgb: 'foto', thermal: 'temperatura', las: 'vista 3D' };
    var PROBLEM = {
        falta_lidar: 'Falta la nube LiDAR. Expórtala desde DJI Terra y actualiza la lista.',
        sin_fotos: 'La carpeta no tiene fotos ni resultados.',
        sin_predio: 'No sabemos a qué predio pertenece este vuelo.'
    };
    var TAB_OF = { listo: 'nuevos', falta_procesar: 'nuevos', en_web: 'web' };

    var flights = [];
    var chosen = {};
    var tab = 'nuevos';
    var running = false;
    var dismissedJob = null;

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }
    function plain(s) {
        return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    function dateText(ymd) {
        return Number(ymd.slice(6, 8)) + ' de ' + MONTHS[Number(ymd.slice(4, 6)) - 1] + ' de ' + ymd.slice(0, 4);
    }
    function count(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
    function tabOf(f) { return TAB_OF[f.status] || 'revisar'; }
    function chosenList() { return Object.keys(chosen).map(function (k) { return chosen[k]; }); }

    var uploadToken = '';
    try { uploadToken = sessionStorage.getItem('ficUploadToken') || ''; } catch (e) { /* noop */ }

    function api(url, options) {
        options = options || {};
        options.headers = Object.assign({}, options.headers || {}, uploadToken ? { 'X-Fic-Upload': uploadToken } : {});
        return fetch(url, options).catch(function () {
            throw new Error('No hay conexión con el programa que sube los vuelos. Revisa que esté abierto y vuelve a intentar.');
        }).then(function (r) {
            return r.json().catch(function () {
                throw new Error('Esta página debe abrirse con el servidor local de FruitSAP.');
            }).then(function (data) {
                if (r.status === 401) {
                    lockUpload();
                    throw new Error(data.error || 'Escribe la clave para subir vuelos.');
                }
                return data;
            });
        }).then(function (data) {
            if (data.error && !data.id) throw new Error(data.error);
            return data;
        });
    }

    function lockUpload() {
        uploadToken = '';
        try { sessionStorage.removeItem('ficUploadToken'); } catch (e) { /* noop */ }
        $('uploadMain').hidden = true;
        $('gate').hidden = false;
    }

    function startUpload() {
        $('gate').hidden = true;
        $('uploadMain').hidden = false;
        try { dismissedJob = sessionStorage.getItem('ficJobVisto'); } catch (e) { /* noop */ }
        api('/api/status').then(function (job) {
            if (!job.id || job.id === dismissedJob) return;
            showJob(job);
            if (running) { render(); poll(job.id, 0); }
        }).catch(function () { /* la lista ya muestra el error de conexión */ });
        loadPredios();
        loadFlights(false);
    }

    function renderPredios(rows) {
        var list = rows || [];
        if (!list.length) {
            $('predioList').innerHTML = '<li>Todavía no hay predios. Añade el primero para poder subir vuelos.</li>';
            return;
        }
        $('predioList').innerHTML = list.map(function (p) {
            var code = p.place_code || p.drone_code || '';
            return '<li><span><b>' + esc(p.name) + '</b><br><small>' + esc(code) +
                (p.comuna ? ' · ' + esc(p.comuna) : '') + '</small></span></li>';
        }).join('');
    }

    function loadPredios() {
        return api('/api/predios').then(function (data) {
            renderPredios(data.predios || []);
        }).catch(function (err) {
            $('predioList').innerHTML = '<li>' + esc(err.message) + '</li>';
        });
    }

    function openPredioForm(prefill) {
        $('predioForm').hidden = false;
        $('predioError').hidden = true;
        if (prefill) {
            if (prefill.name) $('predioName').value = prefill.name;
            if (prefill.place_code) $('predioCode').value = prefill.place_code;
            if (prefill.comuna) $('predioComuna').value = prefill.comuna;
        }
        $('predioName').focus();
    }

    /* ---------- Lista ---------- */

    function flightNote(f) {
        if (f.status === 'falta_procesar') return 'Primero hay que procesar las fotos; tarda más.';
        if (f.status === 'listo' && f.missing.length && f.missing.length < f.products.length) {
            return 'Ya está en el mapa, pero falta: ' + f.missing.map(function (k) { return LAYER[k] || k; }).join(', ') + '.';
        }
        if (tabOf(f) === 'revisar') return f.reason || PROBLEM[f.status] || 'No se puede subir.';
        return SENSOR[f.sensor] || f.sensor_label;
    }

    function flightHtml(f) {
        var selectable = tabOf(f) === 'nuevos';
        var on = !!chosen[f.path];
        var tagText = { listo: 'Listo', falta_procesar: 'Sin procesar', en_web: 'En el mapa' }[f.status] || 'Revisar';
        var warn = f.status !== 'listo' && f.status !== 'en_web';
        var note = flightNote(f);
        var type = SENSOR[f.sensor] || f.sensor_label;
        var el = selectable ? 'label' : 'div';
        return '<' + el + ' class="flight' + (on ? ' flight--on' : '') + '" title="' + esc(f.id) + '">' +
            (selectable
                ? '<input type="checkbox" data-path="' + esc(f.path) + '"' + (on ? ' checked' : '') + (running ? ' disabled' : '') + '>'
                : '') +
            '<div class="flight__main"><b>' + esc(dateText(f.date)) + '</b><span>' + esc(type) +
            (note !== type ? ' · ' + esc(note) : '') + '</span></div>' +
            '<span class="tag' + (warn ? ' tag--warn' : '') + '">' + tagText + '</span></' + el + '>';
    }

    function render() {
        var counts = { nuevos: 0, web: 0, revisar: 0 };
        flights.forEach(function (f) { counts[tabOf(f)] += 1; });
        $('nNuevos').textContent = counts.nuevos;
        $('nWeb').textContent = counts.web;
        $('nRevisar').textContent = counts.revisar;

        var q = plain($('search').value.trim());
        var groups = {};
        var order = [];
        flights.forEach(function (f) {
            if (tabOf(f) !== tab) return;
            if (q && plain(f.predio_name + ' ' + f.id).indexOf(q) < 0) return;
            var key = f.predio_name || 'Sin predio';
            if (!groups[key]) { groups[key] = []; order.push(key); }
            groups[key].push(f);
        });
        if (!order.length) {
            var msg = q
                ? '<b>No encontramos «' + esc($('search').value.trim()) + '»</b>Prueba con otro nombre o mira en las otras pestañas.'
                : tab === 'nuevos' ? '<b>Todo al día</b>No hay vuelos pendientes por subir.'
                    : tab === 'web' ? 'Todavía no hay vuelos en el mapa.' : '<b>Sin problemas</b>Ningún vuelo necesita revisión.';
            $('list').innerHTML = '<div class="empty">' + msg + '</div>';
        } else {
            $('list').innerHTML = order.map(function (name) {
                var parts = name.split(' — ');
                return '<div class="group"><h2>' + esc(parts[1] || parts[0]) +
                    (parts[1] ? ' <small>· ' + esc(parts[0]) + '</small>' : '') + '</h2>' +
                    groups[name].map(flightHtml).join('') + '</div>';
            }).join('');
        }
        renderCart();
    }

    function renderCart() {
        var n = chosenList().length;
        $('cart').hidden = !n || running;
        $('cartText').textContent = count(n, 'vuelo elegido', 'vuelos elegidos');
    }

    function loadFlights(refresh) {
        $('refresh').disabled = true;
        $('list').innerHTML = '<div class="empty"><span class="spinner"></span><p>Buscando vuelos en el disco compartido…</p></div>';
        return api('/api/flights' + (refresh ? '?refresh=1' : '')).then(function (data) {
            flights = data.flights.filter(function (f) { return f.predio_id; });
            var others = data.flights.length - flights.length;
            $('others').textContent = others
                ? 'Hay ' + count(others, 'vuelo de otro proyecto o sin predio reconocido, que no se muestra.', 'vuelos de otros proyectos o sin predio reconocido, que no se muestran.')
                : '';
            var valid = {};
            flights.forEach(function (f) { if (tabOf(f) === 'nuevos') valid[f.path] = f; });
            Object.keys(chosen).forEach(function (p) {
                if (valid[p]) chosen[p] = valid[p];
                else if (!chosen[p]._manual) delete chosen[p];
            });
            render();
        }).catch(function (err) {
            $('list').innerHTML = '<div class="empty"><b>No pudimos cargar los vuelos</b>' + esc(err.message) +
                '<br><button type="button" class="btn" id="retry">Reintentar</button></div>';
            $('retry').onclick = function () { loadFlights(true); };
        }).then(function () { $('refresh').disabled = false; });
    }

    /* ---------- Subida ---------- */

    function showJob(job) {
        var active = job.status === 'queued' || job.status === 'running';
        var failed = (job.result && job.result.failed) || [];
        var done = (job.result && job.result.flights) || [];
        running = active;
        $('job').hidden = false;
        $('job').classList.toggle('job--error', job.status === 'error');
        $('jobSpinner').hidden = !active;
        $('jobActions').hidden = active;
        $('jobMap').hidden = job.status !== 'done';
        $('jobTitle').textContent = active ? 'Subiendo vuelos…'
            : job.status === 'done'
                ? 'Listo: ' + count(done.length, 'vuelo subido', 'vuelos subidos')
                : 'No se pudo completar la subida';
        var avance = '';
        if (active) {
            var lineas = job.log || [];
            for (var i = lineas.length - 1; i >= 0; i--) {
                if (/Gráficos por cuartel: \d+ de \d+/.test(lineas[i])) {
                    avance = lineas[i].replace(/^\s+/, '');
                    break;
                }
            }
        }
        $('jobText').textContent = active
            ? (job.step || 'Preparando') + (avance ? ' · ' + avance : '') +
                '. Puedes cerrar esta página: el proceso sigue mientras el programa esté abierto.' +
                (/gráficos por cuartel/i.test(job.step || '') && !avance
                    ? ' Este paso puede tardar varios minutos y la pantalla puede quedarse igual un rato.'
                    : '')
            : job.status === 'done' ? 'Ya puedes verlos en el mapa.'
                : (job.error || 'El proceso se detuvo.');
        $('jobFailed').hidden = !failed.length;
        $('jobFailed').innerHTML = failed.map(function (f) {
            return '<li><b>' + esc(f.id) + '</b> no se subió: ' + esc(f.error) + '</li>';
        }).join('');
        var log = $('jobLog');
        log.textContent = (job.log || []).join('\n');
        log.scrollTop = log.scrollHeight;
        $('jobClose').onclick = function () {
            dismissedJob = job.id;
            try { sessionStorage.setItem('ficJobVisto', job.id); } catch (e) { /* noop */ }
            $('job').hidden = true;
        };
    }

    function poll(id, misses) {
        api('/api/jobs/' + id).then(function (job) {
            showJob(job);
            if (running) { setTimeout(function () { poll(id, 0); }, 1500); return; }
            if (job.status === 'done') chosen = {};
            loadFlights(true);
        }).catch(function (err) {
            misses = (misses || 0) + 1;
            if (misses < 5) { setTimeout(function () { poll(id, misses); }, 3000); return; }
            showJob({ id: id, status: 'error', error: err.message, log: [] });
            render();
        });
    }

    function openConfirm() {
        var list = chosenList();
        var slow = list.filter(function (f) { return f.status === 'falta_procesar'; }).length;
        $('confirmTitle').textContent = '¿Subir ' + count(list.length, 'vuelo', 'vuelos') + ' al mapa?';
        $('confirmList').innerHTML = list.map(function (f) {
            return '<li><b>' + esc(f.predio_name) + '</b><br>' + esc(dateText(f.date)) + ' · ' + esc(SENSOR[f.sensor] || '') + '</li>';
        }).join('');
        $('confirmNote').textContent = slow
            ? count(slow, 'vuelo necesita', 'vuelos necesitan') + ' procesar fotos primero, así que la subida tardará más.'
            : 'Los vuelos originales no se modifican.';
        $('confirm').showModal();
    }

    function publish() {
        $('confirm').close();
        running = true;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showJob({ status: 'queued', step: 'Enviando', log: [] });
        api('/api/publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folders: chosenList().map(function (f) { return f.path; }) })
        }).then(function (job) { poll(job.id, 0); }).catch(function (err) {
            showJob({ status: 'error', error: err.message, log: [] });
            render();
        });
    }

    /* ---------- Buscar carpeta a mano ---------- */

    var parentPath = null;

    function browse(path) {
        $('browserPath').textContent = 'Abriendo…';
        api('/api/browse' + (path ? '?path=' + encodeURIComponent(path) : '')).then(function (data) {
            var rows = data.path ? data.entries : data.roots;
            parentPath = data.path ? (data.parent || '') : null;
            $('browserBack').hidden = parentPath === null;
            $('browserPath').textContent = data.path || 'Elige dónde buscar:';
            $('browserList').innerHTML = rows.map(function (e) {
                return '<li><button type="button" data-flight="' + (e.is_flight ? 1 : '') + '" data-open="' + esc(e.path) + '">' +
                    (e.is_flight ? '✓ Elegir ' : '') + esc(e.name) + '</button></li>';
            }).join('') || '<li>Esta carpeta está vacía.</li>';
        }).catch(function (err) { $('browserPath').textContent = err.message; });
    }

    function pickManual(path) {
        $('browserPath').textContent = 'Revisando el vuelo…';
        api('/api/flight?path=' + encodeURIComponent(path)).then(function (f) {
            if (tabOf(f) !== 'nuevos') {
                $('browserPath').textContent = f.id + ': ' + (f.status === 'en_web' ? 'ya está en el mapa.' : flightNote(f));
                return;
            }
            f._manual = true;
            chosen[f.path] = f;
            $('browserPath').textContent = f.id + ' quedó elegido. Toca «Subir al mapa» abajo.';
            render();
        }).catch(function (err) { $('browserPath').textContent = err.message; });
    }

    /* ---------- Eventos ---------- */

    document.querySelectorAll('.tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
            tab = btn.dataset.tab;
            document.querySelectorAll('.tab').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
            render();
        });
    });
    $('list').addEventListener('change', function (ev) {
        var path = ev.target.dataset.path;
        if (!path) return;
        if (ev.target.checked) chosen[path] = flights.filter(function (f) { return f.path === path; })[0];
        else delete chosen[path];
        ev.target.closest('.flight').classList.toggle('flight--on', ev.target.checked);
        renderCart();
    });
    $('search').addEventListener('input', render);
    $('refresh').addEventListener('click', function () { loadPredios(); loadFlights(true); });
    $('predioAddOpen').addEventListener('click', function () { openPredioForm(); });
    $('predioCancel').addEventListener('click', function () {
        $('predioForm').hidden = true;
        $('predioForm').reset();
        $('predioError').hidden = true;
    });
    $('predioForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var btn = $('predioSave');
        btn.disabled = true;
        $('predioError').hidden = true;
        api('/api/predios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: $('predioName').value,
                place_code: $('predioCode').value,
                comuna: $('predioComuna').value,
                cultivo: $('predioCultivo').value,
                propietario: $('predioOwner').value
            })
        }).then(function (data) {
            renderPredios(data.predios || []);
            $('predioForm').hidden = true;
            $('predioForm').reset();
            return loadFlights(true);
        }).catch(function (err) {
            $('predioError').hidden = false;
            $('predioError').textContent = err.message;
        }).then(function () { btn.disabled = false; });
    });
    $('cartClear').addEventListener('click', function () { chosen = {}; render(); });
    $('cartGo').addEventListener('click', openConfirm);
    $('confirmNo').addEventListener('click', function () { $('confirm').close(); });
    $('confirmYes').addEventListener('click', publish);
    $('browseOpen').addEventListener('click', function () { $('browser').hidden = false; browse(''); });
    $('browserBack').addEventListener('click', function () { browse(parentPath || ''); });
    $('browserList').addEventListener('click', function (ev) {
        var path = ev.target.dataset.open;
        if (!path) return;
        if (ev.target.dataset.flight) pickManual(path);
        else browse(path);
    });

    $('gateShow').addEventListener('change', function () {
        $('gatePass').type = $('gateShow').checked ? 'text' : 'password';
    });
    $('gateForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var btn = $('gateGo');
        btn.disabled = true;
        $('gateError').hidden = true;
        fetch('/api/unlock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clave: $('gatePass').value })
        }).then(function (r) { return r.json().then(function (data) { return { ok: r.ok, data: data }; }); })
            .then(function (res) {
                if (!res.ok || !res.data.token) throw new Error(res.data.error || 'La clave no es correcta.');
                uploadToken = res.data.token;
                try { sessionStorage.setItem('ficUploadToken', uploadToken); } catch (e) { /* noop */ }
                $('gatePass').value = '';
                startUpload();
            })
            .catch(function (err) {
                $('gateError').hidden = false;
                $('gateError').textContent = err.message || 'No se pudo entrar.';
            })
            .then(function () { btn.disabled = false; });
    });

    function isLocalHost() {
        var host = location.hostname;
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    }

    if (!isLocalHost()) {
        $('gate').hidden = true;
        $('uploadMain').hidden = true;
        $('remoteBlock').hidden = false;
        return;
    }

    if (uploadToken) startUpload();
    else $('gatePass').focus();
})();
