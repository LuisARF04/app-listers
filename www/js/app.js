import { parseLst, decodeBytes } from './parser.js';
import { buildCatalog, searchItems } from './catalog.js';
import { createStore, idbAdapter } from './store.js';
import { esc, COLLECTIONS, homeView, collectionView, itemView, settingsView, gridHtml, chooserSheet, coverSheet, coversView, updateResultHtml, sourcesResultHtml } from './ui.js';
import { importLst } from './importer.js';
import { createCoverQueue, searchCandidates, coverSourceFor, coverState, createThrottledFetcher, testSources } from './covers.js';
import { APP_VERSION } from './version.js';
import { makeImageLoader, shrinkImage } from './images.js';
import { checkForUpdate } from './update.js';

const app = document.getElementById('app');
const store = createStore(idbAdapter());
const hooks = window.__cover ?? {}; // gancho solo para pruebas (fetcher falso)
const baseFetch = hooks.fetcher ?? ((u, o) => fetch(u, o));
// Límites de uso de cada servicio: milisegundos mínimos entre peticiones al mismo servidor.
const fetcher = hooks.intervalMs === 0 ? baseFetch : createThrottledFetcher(baseFetch, {
  'api.jikan.moe': 1100, 'itunes.apple.com': 3000, 'kitsu.io': 300,
  'graphql.anilist.co': 700, 'api.tvmaze.com': 500, 'en.wikipedia.org': 50, 'es.wikipedia.org': 50, 'shikimori.one': 400, 'v3.sg.media-imdb.com': 200,
});
const imageLoader = hooks.imageLoader ?? makeImageLoader(baseFetch);
const coverUrls = new Map(); // id -> URL de la carátula (una sola por carátula)
const ctx = { collections: {}, theme: 'dark', importFiles: null, health: {} };
let paintTimer = null;
const queue = createCoverQueue({
  fetcher, store, concurrency: 6, imageLoader,
  onProgress: (p) => {
    ctx.progress = p;
    const el = document.getElementById('cover-progress');
    if (el) el.textContent = `${p.done} de ${p.total} revisadas`;
  },
  onStored: (item, cover) => {
    coverUrls.set(item.id, URL.createObjectURL(cover.blob));
    clearTimeout(paintTimer);
    paintTimer = setTimeout(() => paintCovers(app), 150);
  },
  onSource: (name, status, err) => {
    const h = (ctx.health[name] ??= { ok: 0, empty: 0, error: 0, last: '' });
    h[status]++;
    if (status === 'error') h.last = err?.message ?? '';
  },
});
window.__ctx = ctx;

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2800);
}

async function firstRun() {
  const manifest = await (await fetch('lists/manifest.json')).json();
  for (const [key, path] of Object.entries(manifest)) {
    const buf = await (await fetch(path)).arrayBuffer();
    const items = buildCatalog(parseLst(decodeBytes(buf)).root, key);
    await store.saveCollection(key, items, { fileName: path.split('/').pop(), loadedAt: Date.now() });
  }
}

async function boot() {
  ctx.version = await currentVersion();
  ctx.theme = await store.getTheme();
  document.documentElement.dataset.theme = ctx.theme;
  navigator.storage?.persist?.().catch(() => {});
  // Las carátulas de versiones anteriores pudieron guardarse corruptas: se vuelven a bajar una vez.
  if (!(await store.getFlag('covers-v2'))) { await store.clearAutoCovers(); await store.setFlag('covers-v2'); }
  await preloadCovers();
  ctx.collections = await store.loadAll();
  if (!Object.keys(ctx.collections).length) {
    app.innerHTML = '<main><p class="empty">Preparando tu catálogo…</p></main>';
    try { await firstRun(); } catch (e) { app.innerHTML = `<main><p class="empty">No se pudieron leer los listados incluidos. ${e.message}</p></main>`; return; }
    ctx.collections = await store.loadAll();
  }
  addEventListener('hashchange', route);
  route();
  startCovers();
  addEventListener('online', startCovers);
}

// Todas las carátulas guardadas se cargan de golpe al abrir: pintar es instantáneo.
async function preloadCovers() {
  for (const [id, c] of Object.entries(await store.loadAllCovers())) {
    if (c?.blob) coverUrls.set(id, URL.createObjectURL(c.blob));
  }
}

function paintCovers(root = app) {
  for (const el of root.querySelectorAll('[data-cover]')) {
    const url = coverUrls.get(el.dataset.cover) ?? coverUrls.get(el.dataset.fallback);
    if (!url || el.dataset.src === url) continue;
    el.dataset.src = url;
    const art = el.querySelector('.art');
    if (art) art.style.backgroundImage = `url(${url})`;
    el.classList.add('has-img');
  }
}

const allItems = () => Object.values(ctx.collections).flatMap((c) => c.items);

function route() {
  const h = location.hash || '#/';
  let m;
  if ((m = h.match(/^#\/c\/(\w+)/))) {
    const def = COLLECTIONS.find((c) => c.key === m[1]);
    if (!def) return go('#/');
    const items = ctx.collections[def.key]?.items ?? [];
    app.innerHTML = collectionView(def, items);
    queue.enqueue(items, { first: true }); // lo que estás viendo se busca primero
    const q = app.querySelector('#q'), res = app.querySelector('#results');
    q.addEventListener('input', () => { res.innerHTML = gridHtml(searchItems(items, q.value)); paintCovers(res); });
    paintCovers(app);
  } else if ((m = h.match(/^#\/i\/(.+)/))) {
    const id = decodeURIComponent(m[1]);
    const it = allItems().find((i) => i.id === id);
    if (!it) return go('#/');
    app.innerHTML = itemView(it, `#/c/${it.collection}`);
    queue.enqueue([it], { first: true });
    app.querySelector('#cover-change').onclick = () => openCoverSheet(it);
    paintCovers(app);
  } else if (h.startsWith('#/ajustes/caratulas')) {
    const filter = h.split('/')[3] ?? '';
    app.innerHTML = '<main><p class="empty">Revisando carátulas…</p></main>';
    coverRows().then((rows) => {
      if (!location.hash.startsWith('#/ajustes/caratulas')) return;
      app.innerHTML = coversView({ rows, filter });
      paintCovers(app);
    });
    return;
  } else if (h.startsWith('#/ajustes')) {
    app.innerHTML = settingsView({ ...ctx, version: ctx.version, health: ctx.health });
    coverRows().then((rows) => {
      const el = document.getElementById('cover-progress');
      if (!el) return;
      ctx.coverCounts = { con: rows.filter((r) => r.state === 'descargada' || r.state === 'manual').length, total: rows.length };
      el.textContent = `${ctx.coverCounts.con} de ${ctx.coverCounts.total} con carátula`;
    });
    app.querySelector('#theme').onclick = async () => {
      ctx.theme = ctx.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = ctx.theme;
      await store.setTheme(ctx.theme);
      route();
    };
    app.querySelector('#update-check').onclick = runUpdateCheck;
    app.querySelector('#sources-test').onclick = runSourcesTest;
  } else {
    app.innerHTML = homeView(ctx.collections, { intro: !ctx.introDone });
    ctx.introDone = true;
  }
  const file = app.querySelector('#file');
  if (file) file.onchange = async (e) => { const fl = [...e.target.files]; e.target.value = ''; await importFiles(fl); };
  scrollTo(0, 0);
}
function chooseCollection() {
  return new Promise((resolve) => {
    document.body.insertAdjacentHTML('beforeend', chooserSheet());
    const sheet = document.getElementById('chooser');
    sheet.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b && e.target !== sheet) return;
      sheet.remove();
      resolve(b?.dataset.pick || null);
    });
  });
}

async function importFiles(files) {
  const names = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c.name]));
  for (const f of files) {
    try {
      const r = await importLst({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, store, chooseCollection);
      if (r.ok) toast(`${names[r.collection]} actualizado: ${r.items} títulos`);
      else if (r.reason === 'no-es-listado') toast(`"${f.name}" no parece un listado .lst`);
    } catch (e) {
      toast(`No se pudo cargar "${f.name}": ${e.message}`);
    }
  }
  ctx.collections = await store.loadAll();
  route();
  startCovers();
}
ctx.importFiles = importFiles;

const collectionName = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c.name]));
async function coverRows() {
  const rows = [];
  for (const it of allItems()) {
    rows.push({ item: it, collectionName: collectionName[it.collection], state: coverState(it, await store.getCover(it.id)) });
  }
  return rows;
}

async function runSourcesTest() {
  const out = document.getElementById('sources-result');
  out.textContent = 'Probando…';
  out.innerHTML = sourcesResultHtml(await testSources(baseFetch));
}

const currentVersion = async () => hooks.version ?? APP_VERSION;

// La actualización se descarga dentro de la app (plugin nativo ApkUpdater) y se abre el instalador de Android.
const apkPlugin = () => window.Capacitor?.Plugins?.ApkUpdater;
let waitingPermission = false;

async function runUpdateCheck() {
  const out = document.getElementById('update-result');
  out.textContent = 'Buscando…';
  const res = await checkForUpdate(ctx.version, fetcher);
  out.innerHTML = updateResultHtml(res);
  const btn = document.getElementById('update-install');
  if (btn) btn.onclick = () => downloadUpdate(res);
}

async function installUpdate() {
  const out = document.getElementById('update-result');
  try {
    const r = await apkPlugin().install();
    waitingPermission = !!r?.needsPermission;
    if (waitingPermission) toast('Activa «Permitir desde esta fuente» y vuelve: la instalación sigue sola');
  } catch (e) { if (out) out.textContent = e?.message ?? 'No se pudo abrir el instalador'; }
}

async function downloadUpdate(res) {
  const U = apkPlugin();
  const out = document.getElementById('update-result');
  if (!U) { // fuera del teléfono (navegador): descarga normal
    window.open(res.url, '_blank');
    return;
  }
  const mb = (n) => (n / 1048576).toFixed(1).replace('.', ',');
  out.innerHTML = `Descargando ${esc(res.version)}… <span id="upd-pct"></span><span class="updbar"><i id="upd-bar"></i></span>`;
  let h = null;
  try {
    h = await U.addListener('progress', (e) => {
      const bar = document.getElementById('upd-bar');
      if (bar) bar.style.width = `${Math.max(0, e.percent)}%`;
      const t = document.getElementById('upd-pct');
      if (t) t.textContent = e.total ? ` ${mb(e.bytes)} de ${mb(e.total)} MB` : '';
    });
  } catch { /* sin barra de progreso */ }
  try {
    await U.download({ url: res.url });
    out.textContent = `Versión ${res.version} descargada. Abriendo el instalador…`;
    await installUpdate();
  } catch (e) {
    out.innerHTML = `${esc(e?.message ?? 'No se pudo descargar la actualización')}<br><button class="btn" id="update-install" style="margin-top:8px">Reintentar</button>`;
    document.getElementById('update-install').onclick = () => downloadUpdate(res);
  } finally { try { h?.remove?.(); } catch { /* nada */ } }
}

// Al volver de los Ajustes de Android con el permiso dado, el instalador se abre solo.
window.Capacitor?.Plugins?.App?.addListener?.('resume', async () => {
  if (!waitingPermission) return;
  try { if ((await apkPlugin().canInstall())?.allowed) { waitingPermission = false; installUpdate(); } } catch { /* nada */ }
});

function startCovers() {
  if (hooks.fetcher || navigator.onLine) queue.enqueue(allItems());
}

async function setManualCover(item, blob) {
  await store.setCover(item.id, { blob, source: 'manual' });
  coverUrls.set(item.id, URL.createObjectURL(blob));
  for (const el of document.querySelectorAll(`[data-cover="${CSS.escape(item.id)}"]`)) {
    el.classList.remove('has-img');
    delete el.dataset.src;
    const art = el.querySelector('.art');
    if (art) art.style.backgroundImage = '';
  }
  paintCovers(app);
}

function openCoverSheet(item, state = {}) {
  document.getElementById('cover-sheet')?.remove();
  const canSearch = !!coverSourceFor(item);
  document.body.insertAdjacentHTML('beforeend', coverSheet({ canSearch, candidates: state.candidates, message: state.message }));
  const sheet = document.getElementById('cover-sheet');
  const close = () => sheet.remove();
  sheet.querySelector('#cover-close').onclick = close;
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  sheet.querySelector('#cover-file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { await setManualCover(item, await shrinkImage(f)); }
    catch { toast('Ese archivo no es una imagen'); return; }
    close();
    toast('Carátula cambiada');
  };
  const searchBtn = sheet.querySelector('#cover-search');
  if (searchBtn) searchBtn.onclick = async () => {
    searchBtn.textContent = 'Buscando…';
    try { openCoverSheet(item, { candidates: await searchCandidates(item, fetcher) }); }
    catch { openCoverSheet(item, { message: 'No se pudo buscar. Revisa tu conexión.' }); }
  };
  sheet.querySelectorAll('[data-cand]').forEach((b) => {
    b.onclick = async () => {
      const c = state.candidates[Number(b.dataset.cand)];
      try {
        await setManualCover(item, await imageLoader(c.url));
        close();
        toast('Carátula cambiada');
      } catch { openCoverSheet(item, { candidates: state.candidates, message: 'No se pudo descargar esa imagen.' }); }
    };
  });
}

const go = (h) => { location.hash = h; };

ctx.store = store; ctx.route = route; ctx.toast = toast;
boot();
