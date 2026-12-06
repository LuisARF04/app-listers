import { parseLst, decodeBytes } from './parser.js';
import { buildCatalogFromTexts, partKey, CATALOG_VERSION, searchItems } from './catalog.js';
import { createStore, idbAdapter } from './store.js';
import { esc, COLLECTIONS, homeView, collectionView, foldersView, actionSheet, moveSheet, confirmSheet, itemView, settingsView, gridHtml, shelfHtml, pendingView, chooserSheet, coverSheet, coversView, updateResultHtml, sourcesResultHtml } from './ui.js';
import { applyOverrides, folderPaths, folderLevel, sortItems, filterItems, pendingItems, progressOf, toggleSeen, toggleSeason, continueWatching, resolveTheme, searchAll } from './library.js';
import { importLst, saveParts } from './importer.js';
import { createCoverQueue, searchCandidates, coverSourceFor, coverState, createThrottledFetcher, testSources } from './covers.js';
import { APP_VERSION } from './version.js';
import { createNavStack } from './nav.js';
import { createDetailsQueue } from './details.js';
import { makeImageLoader, shrinkImage } from './images.js';
import { checkForUpdate } from './update.js';

const app = document.getElementById('app');
const store = createStore(idbAdapter());
const hooks = window.__cover ?? {}; // gancho solo para pruebas (fetcher falso)
const baseFetch = hooks.fetcher ?? ((u, o) => fetch(u, o));
// Límites de uso de cada servicio: milisegundos mínimos entre peticiones al mismo servidor.
const fetcher = hooks.intervalMs === 0 ? baseFetch : createThrottledFetcher(baseFetch, {
  'kitsu.io': 300,
  'graphql.anilist.co': 700, 'api.tvmaze.com': 500, 'en.wikipedia.org': 50, 'es.wikipedia.org': 50, 'shikimori.one': 400, 'www.wikidata.org': 50, 'www.ecured.cu': 300, 'v3.sg.media-imdb.com': 80, 'searching.nintendo-europe.com': 300,
});
const imageLoader = hooks.imageLoader ?? makeImageLoader(baseFetch);
const coverUrls = new Map(); // id -> URL de la carátula (una sola por carátula)
const ctx = { collections: {}, theme: 'dark', importFiles: null, health: {}, watch: {}, favs: [], news: {}, colState: {} };
let paintTimer = null;
const queue = createCoverQueue({
  fetcher, store, concurrency: 8, imageLoader,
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
const detCache = new Map(); // id -> ficha (null = aún no descargada)
const onItem = (id) => location.hash === `#/i/${encodeURIComponent(id)}`;
function redrawItem() { const y = scrollY; route(); scrollTo(0, y); }
const detailsQueue = createDetailsQueue({
  fetcher, store, concurrency: 2,
  onStored: (item, d) => { detCache.set(item.id, d); if (onItem(item.id)) redrawItem(); },
});
// Historial de pantallas y hoja abierta (para el «‹» de la app y el botón atrás del teléfono).
const nav = createNavStack();
let replacing = false;
let openSheetClose = null;
function onHashChange() {
  const h = location.hash || '#/';
  if (replacing) { nav.replaceTop(h); replacing = false; } else nav.visit(h);
  openSheetClose?.();
  route();
}
function goBack(target) {
  if (nav.previous() === target) { history.back(); return; }
  replacing = true;
  location.replace(target);
}
// «‹» de la barra: vuelve atrás de verdad en el historial.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-back]');
  if (!a) return;
  e.preventDefault();
  goBack(a.getAttribute('href'));
});
// Botón atrás del teléfono: primero cierra la hoja abierta; luego retrocede; en el inicio sale de la app.
window.Capacitor?.Plugins?.App?.addListener?.('backButton', () => {
  if (openSheetClose) { openSheetClose(); return; }
  if (nav.canGoBack()) { history.back(); return; }
  if ((location.hash || '#/') !== '#/') { goBack('#/'); return; }
  window.Capacitor.Plugins.App.exitApp?.();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') openSheetClose?.(); });
window.__ctx = ctx;

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2800);
}

// Listados incluidos en la app (manifest: colección -> archivos; «updated» = los que trae nuevos esta versión).
async function bundledManifest() {
  try { return await (await fetch('lists/manifest.json')).json(); } catch { return { lists: {}, updated: [], version: 0 }; }
}
async function bundledParts(paths) {
  const parts = {};
  for (const p of paths) parts[partKey(p)] = decodeBytes(await (await fetch(p)).arrayBuffer());
  return parts;
}

async function firstRun() {
  const m = await bundledManifest();
  for (const [key, paths] of Object.entries(m.lists)) await saveParts(store, key, await bundledParts(paths), paths[0].split('/').pop());
  await store.setNews({});
  await store.setFlag(`lists-v${m.version}`);
}

// Al actualizar la app: los listados nuevos incluidos reemplazan a los guardados (y salen en Novedades);
// el resto se reconstruye desde su texto guardado si cambió la forma de leer los listados.
async function upgradeCatalog() {
  const stale = [];
  const m = await bundledManifest();
  if (m.version && !(await store.getFlag(`lists-v${m.version}`))) {
    for (const key of m.updated ?? []) {
      try { await saveParts(store, key, await bundledParts(m.lists[key]), m.lists[key][0].split('/').pop()); } catch { /* sigue con el resto */ }
    }
    await store.setFlag(`lists-v${m.version}`);
  }
  for (const [key, col] of Object.entries(await store.loadAll())) {
    if (col.meta?.catalogVersion === CATALOG_VERSION) continue;
    let parts = await store.getParts(key);
    if (!Object.keys(parts).length && m.lists?.[key]) {
      try { parts = await bundledParts(m.lists[key]); } catch { /* nada */ }
    }
    if (!Object.keys(parts).length) { stale.push(key); continue; }
    const keys = Object.keys(parts).sort();
    await store.saveCollection(key, buildCatalogFromTexts(keys.map((k) => parts[k]), key), { ...col.meta, catalogVersion: CATALOG_VERSION });
    await store.setParts(key, parts);
  }
  return stale;
}

// El catálogo que se ve = el guardado + los cambios hechos al mantener pulsado (mover / eliminar).
async function reloadCollections() {
  ctx.overrides = await store.getOverrides();
  ctx.collections = applyOverrides(await store.loadAll(), ctx.overrides);
}

function openSheet(html, onClick) {
  document.getElementById('action-sheet')?.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  const sheet = document.getElementById('action-sheet');
  const close = () => { sheet.remove(); if (openSheetClose === close) openSheetClose = null; };
  openSheetClose = close;
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) return close();
    const b = e.target.closest('button');
    if (b) { close(); onClick(b); }
  });
}

async function saveOverrides(change) {
  const o = await store.getOverrides();
  change(o);
  await store.setOverrides(o);
  await reloadCollections();
  const y = scrollY; route(); scrollTo(0, y);
}

function itemMenu(it) {
  openSheet(actionSheet(it), (b) => {
    if (b.dataset.act === 'move') {
      const paths = folderPaths(ctx.collections[it.collection]?.items ?? []);
      openSheet(moveSheet(it, paths), async (m) => {
        if (m.dataset.path === '') return;
        const path = paths[Number(m.dataset.path)];
        await saveOverrides((o) => { o.moved = { ...o.moved, [it.id]: path }; });
        toast(`Movido a ${path.join(' › ')}`);
      });
    } else if (b.dataset.act === 'delete') {
      openSheet(confirmSheet(it), async (c) => {
        if (!c.dataset.ok) return;
        await saveOverrides((o) => { o.deleted = [...new Set([...(o.deleted ?? []), it.id])]; });
        toast(`«${it.title}» eliminado`);
      });
    }
  });
}

// Mantener pulsado un título abre su menú (Mover / Eliminar). El toque normal sigue abriendo la ficha.
let pressTimer = null, pressed = false;
const itemFromCard = (el) => {
  const a = el.closest('[data-card],[data-prow],[data-crow]');
  const id = a && decodeURIComponent((a.dataset.href ?? a.getAttribute('href') ?? '').replace(/^#\/i\//, ''));
  return id ? allItems().find((i) => i.id === id) : null;
};
document.addEventListener('pointerdown', (e) => {
  const it = itemFromCard(e.target);
  if (!it) return;
  pressed = false;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => { pressed = true; navigator.vibrate?.(15); itemMenu(it); }, 550);
});
for (const ev of ['pointerup', 'pointercancel', 'pointermove']) {
  document.addEventListener(ev, (e) => { if (ev !== 'pointermove' || Math.abs(e.movementY) + Math.abs(e.movementX) > 6) clearTimeout(pressTimer); });
}
document.addEventListener('click', (e) => { if (pressed && itemFromCard(e.target)) { e.preventDefault(); e.stopPropagation(); pressed = false; } }, true);
document.addEventListener('contextmenu', (e) => { if (itemFromCard(e.target)) e.preventDefault(); });
// Títulos (tarjetas y filas): se abren con un toque o con Intro, como un enlace.
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-href]');
  if (el && !e.defaultPrevented) location.hash = el.dataset.href;
});
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('[data-href]');
  if (el && e.key === 'Enter') location.hash = el.dataset.href;
});

const darkMq = window.matchMedia?.('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = resolveTheme(ctx.theme, darkMq ? darkMq.matches : true);
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'dark' ? '#111214' : '#f4f4f6');
}

const viewOpts = (extra = {}) => ({ watch: ctx.watch, progress: progressOf, ...extra });

async function saveWatch(id, w) {
  ctx.watch = { ...ctx.watch, [id]: w };
  if (!w.seen && !w.seasons.length) delete ctx.watch[id];
  await store.setWatch(ctx.watch);
}

async function boot() {
  ctx.version = await currentVersion();
  ctx.theme = await store.getTheme();
  applyTheme();
  darkMq?.addEventListener?.('change', applyTheme);
  ctx.watch = await store.getWatch();
  ctx.favs = await store.getFavs();
  ctx.news = await store.getNews();
  navigator.storage?.persist?.().catch(() => {});
  // Las carátulas de versiones anteriores pudieron guardarse corruptas: se vuelven a bajar una vez.
  // covers-v3: se aceptaban resultados de otro año o con otro nombre; se vuelven a buscar (las manuales se conservan).
  // covers-v4: año estricto, EcuRed para novelas y logos para programas: se vuelven a buscar (las manuales se conservan).
  if (!(await store.getFlag('covers-v4'))) { await store.clearAutoCovers(); for (const f of ['covers-v2', 'covers-v3', 'covers-v4']) await store.setFlag(f); }
  // covers-v5: motores nuevos (puente Wikidata→IMDb, iconos de Switch y de programas). Se vuelven a buscar las que
  // no encontraron nada y las automáticas de juegos y programas; las elegidas a mano se quedan.
  if (!(await store.getFlag('covers-v5'))) {
    for (const [id, c] of Object.entries(await store.loadAllCovers())) {
      if (c?.source === 'manual') continue;
      if (c?.source === 'none' || id.startsWith('juegos:') || id.startsWith('programas:')) await store.clearCover(id);
    }
    await store.setFlag('covers-v5');
  }
  // covers-v6: búsqueda por niveles, Wikidata ligero y One-Shots sin prefijo: lo que no encontró nada se vuelve a buscar.
  if (!(await store.getFlag('covers-v6'))) {
    for (const [id, c] of Object.entries(await store.loadAllCovers())) if (c?.source === 'none') await store.clearCover(id);
    await store.setFlag('covers-v6');
  }
  await preloadCovers();
  await reloadCollections();
  if (!Object.keys(ctx.collections).length) {
    app.innerHTML = '<main><p class="empty">Preparando tu catálogo…</p></main>';
    try { await firstRun(); } catch (e) { app.innerHTML = `<main><p class="empty">No se pudieron leer los listados incluidos. ${e.message}</p></main>`; return; }
    await reloadCollections();
  } else {
    ctx.staleLists = await upgradeCatalog();
    await reloadCollections();
    // Los títulos que ahora tienen nombre alternativo vuelven a buscar carátula y ficha si antes no encontraron nada.
    if (!(await store.getFlag('alt-retry-v1'))) {
      for (const it of allItems().filter((i) => i.altTitle)) {
        if ((await store.getCover(it.id))?.source === 'none') await store.clearCover(it.id);
        if ((await store.getDetails(it.id))?.empty) await store.clearDetails(it.id);
      }
      await store.setFlag('alt-retry-v1');
    }
    if (ctx.staleLists.length) {
      const names = ctx.staleLists.map((k) => COLLECTIONS.find((c) => c.key === k)?.name ?? k).join(', ');
      setTimeout(() => toast(`Vuelve a cargar el .lst de ${names} para aplicar las mejoras`), 800);
    }
  }
  nav.visit(location.hash || '#/');
  addEventListener('hashchange', onHashChange);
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
  if (!h.startsWith('#/i/')) ctx.backTo = h.startsWith('#/ajustes') ? null : h;
  if ((m = h.match(/^#\/c\/(\w+)(?:\/(todo|f\/(.+)))?$/))) {
    const def = COLLECTIONS.find((c) => c.key === m[1]);
    if (!def) return go('#/');
    const all = ctx.collections[def.key]?.items ?? [];
    const prefix = m[3] ? m[3].split('/').map(decodeURIComponent) : [];
    const level = folderLevel(all, prefix);
    const hrefOf = (p) => (p.length ? `#/c/${def.key}/f/${p.map(encodeURIComponent).join('/')}` : `#/c/${def.key}`);
    const back = prefix.length ? hrefOf(prefix.slice(0, -1)) : m[2] === 'todo' ? `#/c/${def.key}` : '#/';
    // Un nivel con subcarpetas (Marvel, Películas → Sagas…): primero se eligen las carpetas.
    if (m[2] !== 'todo' && (level.folders.length > 1 || (level.folders.length && level.loose.length))) {
      const title = prefix.length ? prefix[prefix.length - 1] : def.name;
      app.innerHTML = foldersView(def, level.folders, { title, back, prefix, hrefOf, loose: level.loose, top: !prefix.length, total: all.length });
      queue.enqueue(level.loose.length ? level.loose : all);
      paintCovers(app);
      const gq = app.querySelector('#q'), out = app.querySelector('#results'), list = app.querySelector('#folders');
      const scope = prefix.length ? level.folders.flatMap((f) => f.items).concat(level.loose) : all;
      gq.addEventListener('input', () => {
        const q = gq.value.trim();
        out.hidden = !q; list.hidden = !!q;
        if (!q) return;
        out.innerHTML = gridHtml(searchItems(scope, q), viewOpts({ flat: true }));
        paintCovers(out);
      });
      return;
    }
    if (prefix.length && !level.loose.length && !level.folders.length) return go(`#/c/${def.key}`);
    const folder = prefix.length ? { name: prefix[prefix.length - 1] } : null;
    const items = prefix.length ? [...level.loose, ...level.folders.flatMap((f) => f.items)] : all;
    const stKey = prefix.length ? `${def.key}/${prefix.join('/')}` : def.key;
    const st = (ctx.colState[stKey] ??= {});
    app.innerHTML = collectionView(folder ? { ...def, name: folder.name } : def, st, back);
    queue.enqueue(items, { first: true }); // lo que estás viendo se busca primero
    const res = app.querySelector('#results');
    const draw = () => {
      const list = sortItems(filterItems(searchItems(items, st.q ?? ''), st, ctx.watch), st.sort);
      res.innerHTML = gridHtml(list, viewOpts({ flat: !!st.sort || !!folder }));
      paintCovers(res);
    };
    app.querySelector('#q').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
    app.querySelector('#sort').onchange = (e) => { st.sort = e.target.value; draw(); };
    app.querySelector('.filters').addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      if (b.dataset.estado !== undefined) {
        st.estado = b.dataset.estado;
        app.querySelectorAll('[data-estado]').forEach((x) => x.classList.toggle('on', x === b));
      } else {
        st[b.dataset.toggle] = !st[b.dataset.toggle];
        b.classList.toggle('on', st[b.dataset.toggle]);
      }
      draw();
    });
    draw();
  } else if ((m = h.match(/^#\/i\/(.+)/))) {
    const id = decodeURIComponent(m[1]);
    const it = allItems().find((i) => i.id === id);
    if (!it) return go('#/');
    const w = ctx.watch[it.id];
    if (!detCache.has(it.id)) store.getDetails(it.id).then((d) => { detCache.set(it.id, d); if (onItem(it.id)) redrawItem(); });
    app.innerHTML = itemView(it, ctx.backTo ?? `#/c/${it.collection}`, { watch: w, progress: progressOf(it, w), fav: ctx.favs.includes(it.id), details: detCache.get(it.id) });
    detailsQueue.enqueue([it], { first: true });
    app.querySelector('#syn-more')?.addEventListener('click', (e) => {
      const open = app.querySelector('#syn').classList.toggle('clamp');
      e.target.textContent = open ? 'Leer más' : 'Leer menos';
    });
    app.querySelector('#det-refresh')?.addEventListener('click', async () => {
      await store.clearDetails(it.id);
      detCache.set(it.id, null);
      detailsQueue.enqueue([it], { first: true });
      toast('Buscando datos…');
      redrawItem();
    });
    app.querySelectorAll('[data-ext]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openExternal(a.href); }));
    queue.enqueue([it], { first: true });
    app.querySelector('#cover-change').onclick = () => openCoverSheet(it);
    const redraw = () => { const y = scrollY; route(); scrollTo(0, y); };
    app.querySelector('#seen').onclick = async () => { await saveWatch(it.id, toggleSeen(it, ctx.watch[it.id])); redraw(); };
    app.querySelector('#fav').onclick = async () => {
      ctx.favs = ctx.favs.includes(it.id) ? ctx.favs.filter((x) => x !== it.id) : [it.id, ...ctx.favs];
      await store.setFavs(ctx.favs);
      redraw();
    };
    app.querySelectorAll('[data-sseen]').forEach((b) => {
      b.onclick = async () => { await saveWatch(it.id, toggleSeason(it, ctx.watch[it.id], Number(b.dataset.sseen))); redraw(); };
    });
    paintCovers(app);
    return;
  } else if (h.startsWith('#/pendientes')) {
    const groups = COLLECTIONS.map((c) => [c.name, pendingItems(ctx.collections[c.key]?.items ?? [])]).filter(([, l]) => l.length);
    app.innerHTML = pendingView(groups);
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
    app.innerHTML = settingsView({ ...ctx, version: ctx.version, health: ctx.health, removedCount: ctx.overrides?.deleted?.length ?? 0 });
    app.querySelector('#restore-removed')?.addEventListener('click', async () => { await saveOverrides((o) => { o.deleted = []; }); toast('Títulos restaurados'); });
    coverRows().then((rows) => {
      const el = document.getElementById('cover-progress');
      if (!el) return;
      ctx.coverCounts = { con: rows.filter((r) => r.state === 'descargada' || r.state === 'manual').length, total: rows.length };
      el.textContent = `${ctx.coverCounts.con} de ${ctx.coverCounts.total} con carátula`;
    });
    store.countDetails().then((n) => {
      const el = document.getElementById('det-progress');
      if (el) el.textContent = `${n} de ${allItems().filter((i) => i.kind !== 'tool').length} títulos con ficha descargada`;
    });
    app.querySelectorAll('[data-theme-opt]').forEach((b) => {
      b.onclick = async () => { ctx.theme = b.dataset.themeOpt; applyTheme(); await store.setTheme(ctx.theme); route(); };
    });
    app.querySelector('#backup-export').onclick = exportBackup;
    app.querySelector('#backup-file').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await importBackup(f); };
    app.querySelector('#update-check').onclick = runUpdateCheck;
    app.querySelector('#sources-test').onclick = runSourcesTest;
  } else {
    const items = allItems();
    const byId = new Map(items.map((i) => [i.id, i]));
    app.innerHTML = homeView(ctx.collections, {
      intro: !ctx.introDone, news: ctx.news, pendingCount: pendingItems(items).length,
      continueHtml: shelfHtml('Seguir viendo', continueWatching(items, ctx.watch).slice(0, 12), viewOpts()),
      favsHtml: shelfHtml('Favoritos', ctx.favs.map((id) => byId.get(id)).filter(Boolean), viewOpts()),
    });
    ctx.introDone = true;
    const gq = app.querySelector('#gq'), out = app.querySelector('#home-results'), body = app.querySelector('#home-body');
    gq.addEventListener('input', () => {
      const q = gq.value.trim();
      out.hidden = !q; body.hidden = !!q;
      if (!q) return;
      const list = searchAll(ctx.collections, q).slice(0, 60);
      out.innerHTML = gridHtml(list, viewOpts({ flat: true, withCollection: true, emptyText: 'Nada coincide con esa búsqueda.' }));
      paintCovers(out);
    });
    app.querySelector('#news-ok')?.addEventListener('click', async () => { ctx.news = {}; await store.setNews({}); route(); });
    paintCovers(app);
  }
  const file = app.querySelector('#file');
  if (file) file.onchange = async (e) => { const fl = [...e.target.files]; e.target.value = ''; await importFiles(fl); };
  scrollTo(0, 0);
}
function chooseCollection() {
  return new Promise((resolve) => {
    document.body.insertAdjacentHTML('beforeend', chooserSheet());
    const sheet = document.getElementById('chooser');
    const done = (v) => { sheet.remove(); openSheetClose = null; resolve(v); };
    openSheetClose = () => done(null);
    sheet.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b && e.target !== sheet) return;
      done(b?.dataset.pick || null);
    });
  });
}

async function importFiles(files) {
  const names = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c.name]));
  for (const f of files) {
    try {
      const r = await importLst({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, store, chooseCollection);
      if (r.ok) {
        const n = (r.news?.added.length ?? 0) + (r.news?.grown.length ?? 0);
        toast(`${names[r.collection]} actualizado: ${r.items} títulos${n ? ` · ${n} con novedades` : ''}`);
      }
      else if (r.reason === 'no-es-listado') toast(`"${f.name}" no parece un listado .lst`);
    } catch (e) {
      toast(`No se pudo cargar "${f.name}": ${e.message}`);
    }
  }
  await reloadCollections();
  ctx.news = await store.getNews();
  route();
  startCovers();
}
ctx.importFiles = importFiles;

// Copia de seguridad (archivo JSON). En el teléfono se comparte (Drive, WhatsApp, Archivos…); en el navegador se descarga.
const blobToText = (b) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(b); });
const textToBlob = async (t) => (await fetch(t)).blob();

async function exportBackup() {
  const text = JSON.stringify(await store.exportBackup(blobToText));
  const name = `lister-copia-${new Date().toISOString().slice(0, 10)}.json`;
  const P = window.Capacitor?.Plugins;
  try {
    if (P?.Filesystem && P?.Share) {
      const { uri } = await P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await P.Share.share({ title: 'Copia de Lister', files: [uri] });
      return;
    }
  } catch (e) { if (!/cancel/i.test(e?.message ?? '')) toast('No se pudo compartir la copia'); return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
  toast('Copia guardada');
}

async function importBackup(file) {
  try {
    await store.importBackup(JSON.parse(await file.text()), textToBlob);
  } catch { toast('Ese archivo no es una copia de Lister'); return; }
  ctx.theme = await store.getTheme(); applyTheme();
  ctx.watch = await store.getWatch(); ctx.favs = await store.getFavs();
  coverUrls.clear(); await preloadCovers();
  toast('Copia restaurada');
  route();
}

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
  if (!hooks.fetcher && !navigator.onLine) return;
  queue.enqueue(allItems());
  detailsQueue.enqueue(allItems());
}

function openExternal(url) {
  const browser = window.Capacitor?.Plugins?.Browser;
  if (browser?.open) browser.open({ url }); else window.open(url, '_blank');
}

async function setManualCover(item, blob, ref) {
  await store.setCover(item.id, { blob, source: 'manual', ...(ref ? { ref: ref.id, refSource: ref.source } : {}) });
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
  const close = () => { sheet.remove(); if (openSheetClose === close) openSheetClose = null; };
  openSheetClose = close;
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
        await setManualCover(item, await imageLoader(c.url, item), c.ref ? { id: c.ref, source: c.source } : null);
        await store.clearDetails(item.id); detCache.set(item.id, null); detailsQueue.enqueue([item], { first: true });
        close();
        toast('Carátula cambiada');
      } catch { openCoverSheet(item, { candidates: state.candidates, message: 'No se pudo descargar esa imagen.' }); }
    };
  });
}

const go = (h) => { location.hash = h; };

ctx.store = store; ctx.route = route; ctx.toast = toast;
boot();
