import { parseLst, decodeBytes } from './parser.js';
import { buildCatalog, searchItems } from './catalog.js';
import { createStore, idbAdapter } from './store.js';
import { COLLECTIONS, homeView, collectionView, itemView, settingsView, gridHtml } from './ui.js';

const app = document.getElementById('app');
const store = createStore(idbAdapter());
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
}

export async function paintCovers(root) {
  for (const el of root.querySelectorAll('[data-cover]')) {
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
    paintCovers(app);
  } else if (h.startsWith('#/ajustes')) {
    app.innerHTML = settingsView(ctx);
    app.querySelector('#theme').onclick = async () => {
      ctx.theme = ctx.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = ctx.theme;
      await store.setTheme(ctx.theme);
      route();
    };
    app.querySelector('#file').onchange = (e) => ctx.importFiles?.(e.target.files);
  } else {
    app.innerHTML = homeView(ctx.collections);
  }
  scrollTo(0, 0);
}
const go = (h) => { location.hash = h; };

ctx.store = store; ctx.route = route; ctx.toast = toast;
boot();
