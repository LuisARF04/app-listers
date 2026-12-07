// Lister: revisión en segundo plano (Background Runner), también con la app cerrada.
// Corre cada ~15 min o más (lo decide Android). Avisa de: versión nueva de la app, episodios nuevos
// y estrenos digitales de lo que tienes «por descargar». Este archivo no puede importar módulos.

var RELEASES = 'https://api.github.com/repos/LuisARF04/app-listers/releases/latest';
var DIGITAL = 'https://www.dvdsreleasedates.com/digital-releases/';
var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
var MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

function now() { return typeof __NOW__ !== 'undefined' ? __NOW__ : Date.now(); }
function readJSON(key, dflt) {
  try { var v = CapacitorKV.get(key); var s = v && v.value; return s ? JSON.parse(s) : dflt; } catch (e) { return dflt; }
}
function writeJSON(key, val) { CapacitorKV.set(key, JSON.stringify(val)); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function fmt(d) { var p = d.split('-'); return Number(p[2]) + ' ' + MES[Number(p[1]) - 1] + ' ' + p[0]; }
function key(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/\b(the|el|la|los|las|a|an)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}
function versionParts(v) { return String(v).replace(/^v/i, '').split('.').map(function (n) { return Number(n) || 0; }); }
function newer(a, b) {
  var pa = versionParts(a), pb = versionParts(b);
  for (var i = 0; i < Math.max(pa.length, pb.length); i++) { var d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return false;
}
var nextId = 1;
// Sin hora programada: se muestra al momento (las programadas no son exactas en Android 12+).
function notify(list, title, body) {
  list.push({ id: (Math.floor(now() / 1000) % 100000) * 10 + (nextId++ % 10), title: title, body: body });
}
function send(list) {
  if (!list.length) return;
  try { CapacitorNotifications.schedule(list); }
  catch (e) {
    // Por si esta versión del motor exige una hora: se programa para dentro de un segundo.
    CapacitorNotifications.schedule(list.map(function (n) { return Object.assign({}, n, { scheduleAt: new Date(now() + 1000) }); }));
  }
}
var HEADERS = { 'User-Agent': 'Lister-Android', Accept: 'application/json' };
// El motor del teléfono puede rechazar las opciones de fetch: entonces se repite sin ellas.
var plainFetch = false;
async function get(url) {
  if (!plainFetch) {
    try { return await fetch(url, { method: 'GET', headers: HEADERS }); }
    catch (e) { plainFetch = true; }
  }
  return fetch(url);
}
async function getJSON(url) { var r = await get(url); if (!r.ok) throw new Error('http-' + r.status); return r.json(); }
async function getText(url) { var r = await get(url); if (!r.ok) throw new Error('http-' + r.status); return r.text(); }

function parseDigital(html) {
  var out = [], date = null, m;
  var re = /(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})|<a[^>]+href="[^"]*\/movies\/\d+\/[^"]+"[^>]*>([^<]{2,160})<\/a>/g;
  while ((m = re.exec(html))) {
    if (m[1]) { var mi = MONTHS.indexOf(m[1].toLowerCase()) + 1; if (mi) date = m[3] + '-' + pad(mi) + '-' + pad(Number(m[2])); continue; }
    if (date) out.push({ title: m[4].trim().replace(/&amp;/g, '&'), date: date });
  }
  return out;
}

async function checkVersion(state, seen, out) {
  if (!state.version) return;
  var j = await getJSON(RELEASES);
  var v = (/\d+(?:\.\d+)+/.exec(j.tag_name || '') || [])[0];
  if (v && newer(v, state.version) && seen.tag !== v) {
    notify(out, 'Nueva versión de Lister', 'La versión ' + v + ' está lista. Ábrela en Ajustes para actualizar.');
    seen.tag = v;
  }
}

async function checkSeries(state, seen, out) {
  seen.aired = seen.aired || {};
  for (var i = 0; i < (state.series || []).length; i++) {
    var s = state.series[i];
    try {
      var eps = await getJSON('https://api.tvmaze.com/shows/' + s.tvmaze + '/episodes');
      var aired = eps.filter(function (e) { return e.number != null && Date.parse(e.airstamp || e.airdate) <= now(); });
      var known = seen.aired[s.id] != null ? seen.aired[s.id] : s.aired;
      if (aired.length > known) {
        var fresh = aired.slice(known).map(function (e) { return 'T' + e.season + 'E' + e.number; });
        notify(out, s.title + ': ' + (fresh.length === 1 ? 'episodio nuevo' : fresh.length + ' episodios nuevos'), fresh.slice(-4).join(', ') + ' ya se emitió.');
      }
      seen.aired[s.id] = Math.max(known, aired.length);
    } catch (e) { /* se reintenta en la próxima revisión */ }
  }
}

async function checkMovies(state, seen, out) {
  var movies = state.movies || [];
  if (!movies.length) return;
  seen.movies = seen.movies || {};
  var list = [];
  try { list = parseDigital(await getText(DIGITAL)); } catch (e) { /* sin la lista */ }
  var today = new Date(now()).toISOString().slice(0, 10);
  for (var i = 0; i < movies.length; i++) {
    var mv = movies[i];
    var st = seen.movies[mv.id] || { confirmed: !!mv.confirmed, date: mv.confirmed ? mv.digital : null, out: false };
    var names = [mv.title].concat(mv.alt || []).map(key);
    var hit = list.find(function (x) { return names.indexOf(key(x.title)) >= 0; });
    if (hit && (!st.confirmed || st.date !== hit.date)) {
      notify(out, 'Fecha digital confirmada', '«' + mv.title + '» sale en digital el ' + fmt(hit.date) + '.');
      st.confirmed = true; st.date = hit.date;
    }
    if (st.confirmed && st.date && st.date <= today && !st.out) {
      notify(out, 'Ya en digital: ' + mv.title, 'Ya se puede descargar. Está en tu lista «Por descargar».');
      st.out = true;
    }
    seen.movies[mv.id] = st;
  }
}

// La app le pasa lo que tiene que vigilar.
addEventListener('sync', function (resolve, reject, args) {
  try {
    writeJSON('state', { version: args.version, series: args.series || [], movies: args.movies || [] });
    resolve();
  } catch (e) { reject(e); }
});

// Revisión periódica (y «Revisar ahora» desde Ajustes). Lo avisado solo se marca si la notificación salió.
addEventListener('checkIn', async function (resolve) {
  var state = readJSON('state', null);
  var run = { at: now(), sent: 0, error: null, version: state && state.version };
  if (!state) { run.error = 'La app aún no le pasó qué vigilar'; writeJSON('lastRun', run); resolve(run); return; }
  var seen = readJSON('seen', {});
  var out = [];
  try { await checkVersion(state, seen, out); } catch (e) { run.error = 'GitHub: ' + (e && e.message); }
  await checkSeries(state, seen, out);
  await checkMovies(state, seen, out);
  try { send(out); run.sent = out.length; writeJSON('seen', seen); }
  catch (e) { run.error = 'No se pudo mostrar la notificación: ' + (e && e.message); }
  writeJSON('lastRun', run);
  resolve(run);
});

addEventListener('test', function (resolve) {
  try {
    send([{ id: 99999, title: 'Lister', body: 'Las notificaciones funcionan.' }]);
    resolve({ ok: true });
  } catch (e) { resolve({ ok: false, error: String(e && e.message) }); }
});

addEventListener('status', function (resolve) {
  resolve(readJSON('lastRun', { at: null, sent: 0, error: null }));
});
