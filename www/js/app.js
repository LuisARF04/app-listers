import { parseLst, decodeBytes } from './parser.js';
import { buildCatalog, searchItems } from './catalog.js';
import { createStore, idbAdapter } from './store.js';
import { COLLECTIONS, homeView, collectionView, itemView, settingsView, gridHtml, chooserSheet, coverSheet } from './ui.js';
import { importLst } from './importer.js';
import { createCoverQueue, searchCandidates, downloadImage, coverSourceFor } from './covers.js';

const app = document.getElementById('app');
const store = createStore(idbAdapter());
const hooks = window.__cover ?? {}; // gancho solo para pruebas (fetcher falso)
const fetcher = hooks.fetcher ?? ((u) => fetch(u));
let paintTimer = null;
const queue = createCoverQueue({
  fetcher, store, intervalMs: hooks.intervalMs ?? 1100,
  onProgress: (p) => {
    ctx.progress = p;
    const el = document.getElementById('cover-progress');
    if (el) el.textContent = `${p.done} de ${p.total} revisadas`;
    clearTimeout(paintTimer);
    paintTimer = setTimeout(() => paintCovers(app), 300);
  },
});
const ctx = { collections: {}, theme: 'dark', importFiles: null };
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
  ctx.theme = await store.getTheme();
  document.documentElement.dataset.theme = ctx.theme;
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

export async function paintCovers(root) {
  for (const el of root.querySelectorAll('[data-cover]:not(.has-img)')) {
    const c = await store.getCover(el.dataset.cover);
    if (c?.blob) {
      el.style.backgroundImage = `url(${URL.createObjectURL(c.blob)})`;
      el.classList.add('has-img');
    }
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
  } else if (h.startsWith('#/ajustes')) {
    app.innerHTML = settingsView(ctx);
    app.querySelector('#theme').onclick = async () => {
      ctx.theme = ctx.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = ctx.theme;
      await store.setTheme(ctx.theme);
      route();
    };
  } else {
    app.innerHTML = homeView(ctx.collections);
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

function startCovers() {
  if (hooks.fetcher || navigator.onLine) queue.enqueue(allItems());
}

async function setManualCover(item, blob) {
  await store.setCover(item.id, { blob, source: 'manual' });
  for (const el of document.querySelectorAll(`[data-cover="${CSS.escape(item.id)}"]`)) {
    el.classList.remove('has-img');
    el.style.backgroundImage = '';
  }
  await paintCovers(app);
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
    await setManualCover(item, f);
    close();
    toast('Carátula cambiada');
  };
  sheet.querySelector('#cover-search').onclick = async () => {
    try { openCoverSheet(item, { candidates: await searchCandidates(item, fetcher) }); }
    catch { openCoverSheet(item, { message: 'No se pudo buscar. Revisa tu conexión.' }); }
  };
  sheet.querySelectorAll('[data-cand]').forEach((b) => {
    b.onclick = async () => {
      const c = state.candidates[Number(b.dataset.cand)];
      try {
        await setManualCover(item, await downloadImage(c.url, fetcher));
        close();
        toast('Carátula cambiada');
      } catch { openCoverSheet(item, { candidates: state.candidates, message: 'No se pudo descargar esa imagen.' }); }
    };
  });
}

const go = (h) => { location.hash = h; };

ctx.store = store; ctx.route = route; ctx.toast = toast;
boot();
