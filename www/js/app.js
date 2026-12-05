import { parseLst, decodeBytes } from './parser.js';
import { buildCatalog, searchItems } from './catalog.js';
import { createStore, idbAdapter } from './store.js';
import { COLLECTIONS, homeView, collectionView, itemView, settingsView, gridHtml, chooserSheet, coverSheet, coversView, updateResultHtml, sourcesResultHtml } from './ui.js';
import { importLst } from './importer.js';
import { createCoverQueue, searchCandidates, coverSourceFor, coverState, createThrottledFetcher, testSources } from './covers.js';
import { makeImageLoader, shrinkImage } from './images.js';
import { checkForUpdate } from './update.js';

const app = document.getElementById('app');
const store = createStore(idbAdapter());
const hooks = window.__cover ?? {}; // gancho solo para pruebas (fetcher falso)
const baseFetch = hooks.fetcher ?? ((u, o) => fetch(u, o));
// Límites de uso de cada servicio: milisegundos mínimos entre peticiones al mismo servidor.
const fetcher = hooks.intervalMs === 0 ? baseFetch : createThrottledFetcher(baseFetch, {
  'api.jikan.moe': 1100, 'itunes.apple.com': 3000, 'kitsu.io': 300,
  'graphql.anilist.co': 700, 'api.tvmaze.com': 500, 'en.wikipedia.org': 100,
});
const imageLoader = hooks.imageLoader ?? makeImageLoader(baseFetch);
const coverUrls = new Map(); // id -> URL de la carátula (una sola por carátula)
const ctx = { collections: {}, theme: 'dark', importFiles: null, health: {} };
let paintTimer = null;
const queue = createCoverQueue({
  fetcher, store, concurrency: 3, imageLoader,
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
  for (const el of root.querySelectorAll('[data-cover]:not(.has-img)')) {
    const url = coverUrls.get(el.dataset.cover);
    if (!url) continue;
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
    const q = app.querySelector('#q'), res = app.querySelector('#results');
    q.addEventListener('input', () => { res.innerHTML = gridHtml(searchItems(items, q.value)); paintCovers(res); });
    paintCovers(app);
  } else if ((m = h.match(/^#\/i\/(.+)/))) {
    const id = decodeURIComponent(m[1]);
    const it = allItems().find((i) => i.id === id);
    if (!it) return go('#/');
    app.innerHTML = itemView(it, `#/c/${it.collection}`);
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

async function currentVersion() {
  if (hooks.version) return hooks.version;
  try { return (await window.Capacitor?.Plugins?.App?.getInfo?.())?.version ?? null; } catch { return null; }
}

async function runUpdateCheck() {
  const out = document.getElementById('update-result');
  out.textContent = 'Buscando…';
  const res = await checkForUpdate(ctx.version, fetcher);
  out.innerHTML = updateResultHtml(res);
  const btn = document.getElementById('update-install');
  if (btn) btn.onclick = () => openExternal(res.url);
}

function openExternal(url) {
  const browser = window.Capacitor?.Plugins?.Browser;
  if (browser?.open) browser.open({ url });
  else window.open(url, '_blank');
}

function startCovers() {
  if (hooks.fetcher || navigator.onLine) queue.enqueue(allItems());
}

async function setManualCover(item, blob) {
  await store.setCover(item.id, { blob, source: 'manual' });
  coverUrls.set(item.id, URL.createObjectURL(blob));
  for (const el of document.querySelectorAll(`[data-cover="${CSS.escape(item.id)}"]`)) {
    el.classList.remove('has-img');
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
