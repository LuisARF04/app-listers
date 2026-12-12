import { parseLst, decodeBytes } from './parser.js';
import { buildCatalogFromTexts, partKey, CATALOG_VERSION, searchItems, collectionFromFilename } from './catalog.js';
import { createStore, idbAdapter } from './store.js';
import { platformAddHtml, esc, plural, COLLECTIONS, setCustomCollections, homeView, collectionView, foldersView, actionSheet, moveSheet, confirmSheet, iconGridHtml, searchView, onlineResultsHtml, addWantedSheet, folderOptions, wantedView, itemView, settingsView, gridHtml, shelfHtml, pendingView, chooserSheet, coverSheet, coversView, sourcesResultHtml } from './ui.js';
import { applyOverrides, folderPaths, folderLevel, sortItems, filterItems, pendingItems, progressOf, toggleSeen, toggleSeason, continueWatching, resolveTheme, searchAll } from './library.js';
import { importLst, saveParts } from './importer.js';
import { programSearchName, searchTitles, createCoverQueue, searchCandidates, coverSourceFor, coverState, createThrottledFetcher, testSources, IMDB_SOURCES } from './covers.js';
import { APP_VERSION } from './version.js';
import { createNavStack } from './nav.js';
import { createDetailsQueue } from './details.js';
import { searchOnline, wantedFromResult, applyWanted, markOwned, ownedSeasons } from './online.js';
import { makeImageLoader, shrinkImage } from './images.js';
import { checkForUpdate, compareVersions } from './update.js';
import { releaseInfo, fetchDigitalList, releaseText, fmtDate, newEpisodes, sagaMissing, strictKey } from './releases.js';
import { refFromCover, fetchDetails } from './details.js';
import { DEFAULT_SITES, siteName, siteUrls, findOnPage, testSite, searchSites, key as siteKey } from './sites.js';
import { statsView, followingView, listsView, sitesView, hiddenView, removedView, sitesBoxHtml, releaseBoxHtml, episodesBoxHtml, sagaGapsHtml, estrenosView, estrenosListHtml, ESTRENO_TABS, estrenosRowHtml, estrenoSheet, tabbarHtml, TABS } from './ui.js';
import { PLATFORMS, DEFAULT_PLATFORMS, monthRange, monthlySeries, monthlyFilms, monthlyDigital, monthlyCinemaWiki, monthlyCinemaDvd, cinemaBigOnly, mergeCinema, monthlyPlatformOriginals, monthlySwitchGames, platformName } from './estrenos.js';
import { imdbPoster, req } from './covers.js';
import { toggleFollow, followStateForWorker, upcomingFollowed } from './following.js';
import { collectionStats } from './stats.js';

const app = document.getElementById('app');
const store = createStore(idbAdapter());
const hooks = window.__cover ?? {}; // gancho solo para pruebas (fetcher falso)
const baseFetch = hooks.fetcher ?? ((u, o) => fetch(u, o));
// Límites de uso de cada servicio: milisegundos mínimos entre peticiones al mismo servidor.
const fetcher = hooks.intervalMs === 0 ? baseFetch : createThrottledFetcher(baseFetch, {
  'kitsu.io': 300,
  'www.dvdsreleasedates.com': 1000, 'query.wikidata.org': 1000,
  'graphql.anilist.co': 700, 'api.tvmaze.com': 500, 'en.wikipedia.org': 50, 'es.wikipedia.org': 50, 'shikimori.one': 400, 'www.wikidata.org': 50, 'www.ecured.cu': 300, 'v3.sg.media-imdb.com': 80, 'searching.nintendo-europe.com': 300,
});
const imageLoader = hooks.imageLoader ?? makeImageLoader(baseFetch);
const coverUrls = new Map(); // id -> URL de la carátula (una sola por carátula)
const ctx = { collections: {}, theme: 'dark', importFiles: null, health: {}, watch: {}, favs: [], news: {}, colState: {}, releases: {}, episodes: {}, sagaGaps: {} };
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
// Repintar sin perder dónde estabas: ni el desplazamiento vertical ni el de las filas que se deslizan de lado.
function redrawItem() {
  const y = scrollY;
  const shelves = [...app.querySelectorAll('.shelf')].map((el) => [el.previousElementSibling?.textContent ?? '', el.scrollLeft]);
  route();
  const now = [...app.querySelectorAll('.shelf')];
  for (const [label, x] of shelves) {
    const el = now.find((n) => (n.previousElementSibling?.textContent ?? '') === label);
    if (el && x) el.scrollLeft = x;
  }
  scrollTo(0, y);
}
const detailsQueue = createDetailsQueue({
  fetcher, store, concurrency: 2,
  onStored: (item, d) => { detCache.set(item.id, d); if (onItem(item.id)) redrawItem(); },
});
// Historial de pantallas y hoja abierta (para el «‹» de la app y el botón atrás del teléfono).
const nav = createNavStack();
let replacing = false;
let openSheetClose = null;
// Al volver atrás, cada pantalla sigue por donde ibas (posición guardada al salir de ella).
const scrollMem = new Map();
let curHash = location.hash || '#/';
function onHashChange() {
  const h = location.hash || '#/';
  scrollMem.set(curHash, scrollY);
  curHash = h;
  let dir = 'fwd';
  if (replacing) { nav.replaceTop(h); replacing = false; dir = 'back'; } else dir = nav.visit(h) === 'back' ? 'back' : 'fwd';
  const back = dir === 'back';
  if (TABS.some(([t]) => t === h)) dir = 'tab';
  openSheetClose?.();
  route();
  animateEnter(dir);
  const y = back ? scrollMem.get(h) : 0;
  if (y) { scrollTo(0, y); requestAnimationFrame(() => scrollTo(0, y)); }
}
// Transición entre pantallas: entra deslizándose (adelante/atrás) o con un fundido (barra de abajo).
function animateEnter(dir) {
  app.classList.remove('anim-fwd', 'anim-back', 'anim-tab');
  void app.offsetWidth;
  app.classList.add(`anim-${dir}`);
  scrollTo(0, 0);
}
// Barra de abajo, siempre visible; marca la sección en la que estás.
const tabbar = document.createElement('nav');
tabbar.id = 'tabbar';
tabbar.setAttribute('aria-label', 'Secciones');
document.body.appendChild(tabbar);
// Como en Wallet: cápsula flotante y un fondo de color que se desliza hasta la sección activa.
function updateTabbar() {
  const h = location.hash || '#/';
  const active = TABS.map(([t]) => t).find((t) => (t === '#/' ? h === '#/' || h === '' || h === '#' : h.startsWith(t))) ?? '';
  const count = (ctx.wanted ?? []).length;
  if (tabbar.dataset.count !== String(count) || !tabbar.firstChild) {
    tabbar.innerHTML = tabbarHtml(active, count);
    tabbar.dataset.count = String(count);
    tabbar.classList.add('snap');
  }
  tabbar.querySelectorAll('.tbi').forEach((a) => {
    const on = a.getAttribute('href') === active;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const ind = tabbar.querySelector('.pill-ind'), act = tabbar.querySelector('.tbi.on');
  if (!ind) return;
  if (!act) { ind.style.opacity = '0'; return; }
  if (ind.dataset.at && ind.dataset.at !== active) { ind.classList.remove('squish'); void ind.offsetWidth; ind.classList.add('squish'); }
  ind.dataset.at = active;
  ind.style.opacity = '1';
  ind.style.width = `${act.offsetWidth}px`;
  ind.style.transform = `translateX(${act.offsetLeft}px)`;
  requestAnimationFrame(() => tabbar.classList.remove('snap'));
}
addEventListener('resize', () => { tabbar.classList.add('snap'); updateTabbar(); });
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

// En Programas todo instalador es un programa (y busca su icono), aunque el catálogo se guardara con una versión vieja.
function fixKinds(cols) {
  const p = cols.programas;
  if (p?.items?.some((i) => i.kind === 'tool')) cols.programas = { ...p, items: p.items.map((i) => (i.kind === 'tool' ? { ...i, kind: 'program' } : i)) };
  return cols;
}
// El catálogo que se ve = el guardado + los cambios hechos al mantener pulsado (mover / eliminar).
async function reloadCollections() {
  ctx.overrides = await store.getOverrides();
  ctx.wanted = await store.getWanted();
  setCustomCollections(await store.getCustomCollections());
  ctx.collections = applyWanted(applyOverrides(fixKinds(await store.loadAll()), ctx.overrides), ctx.wanted);
}

// Lo que estaba «por descargar» y ya aparece en un listado se quita de la lista y sale en Novedades.
async function checkOwned() {
  const { owned, remaining } = markOwned(ctx.wanted ?? [], allItems().filter((i) => !i.wanted));
  if (!owned.length) return;
  await store.setWanted(remaining);
  for (const o of owned) await store.clearCover(o.wanted.id);
  const news = await store.getNews();
  news._owned = [...new Set([...(news._owned ?? []), ...owned.map((o) => o.item.title)])];
  await store.setNews(news);
  ctx.news = news;
  await reloadCollections();
  toast(owned.length === 1 ? `Ya tienes «${owned[0].item.title}»: quitado de Por descargar` : `Ya tienes ${owned.length} títulos que estaban en Por descargar`);
  return true;
}

async function saveWanted(change) {
  const list = await store.getWanted();
  const next = change(list) ?? list;
  await store.setWanted(next);
  await reloadCollections();
  syncBackground();
}

// Fechas de estreno (cines y digital) de las películas «por descargar».
const HALF_DAY = 12 * 3600 * 1000;
const releaseLine = (it) => esc(releaseText(ctx.releases[it.id]));
const rerenderIf = (hashes) => { if (hashes.includes(location.hash)) redrawItem(); };
let releasesRunning = false;
async function refreshReleases({ only = null, force = false } = {}) {
  if (releasesRunning || navigator.onLine === false) return;
  const due = (ctx.wanted ?? []).filter((w) => w.kind === 'movie' && (!only || w.id === only)
    && (force || !ctx.releases[w.id] || Date.now() - ctx.releases[w.id].checkedAt > HALF_DAY));
  if (!due.length) return;
  releasesRunning = true;
  try {
    let digitalList = [];
    try { digitalList = await fetchDigitalList(fetcher); } catch { /* sin la lista: queda Wikipedia y la estimación */ }
    for (const w of due) {
      try {
        const r = await releaseInfo(w, fetcher, { digitalList });
        ctx.releases[w.id] = { ...r, title: w.title, notified: ctx.releases[w.id]?.notified ?? null };
        await store.setMeta('releases', ctx.releases);
        syncBackground();
        rerenderIf(['#/por-descargar', `#/i/${encodeURIComponent(w.id)}`]);
      } catch { /* se reintenta en la próxima revisión */ }
    }
  } finally { releasesRunning = false; }
}

// Episodios nuevos de series que siguen en emisión (TVMaze), comparados con tu listado.
const episodeCandidate = (i) => i.kind === 'series' && !i.wanted && !['animes', 'novelas'].includes(i.collection);
async function checkEpisodes(it) {
  try {
    const ep = await newEpisodes(it, refFromCover(await store.getCover(it.id)), fetcher);
    ctx.episodes[it.id] = { ...(ep ?? { none: true }), checkedAt: Date.now(), title: it.title, notifiedCount: ctx.episodes[it.id]?.notifiedCount ?? 0 };
    await store.setMeta('episodes', ctx.episodes);
    syncBackground();
  } catch { /* sin conexión: se reintenta */ }
}
let episodesRunning = false;
async function refreshEpisodes() {
  if (episodesRunning || navigator.onLine === false) return;
  const due = allItems().filter((i) => episodeCandidate(i) && (i.airing || i.status === 'airing' || ctx.episodes[i.id]?.running)
    && Date.now() - (ctx.episodes[i.id]?.checkedAt ?? 0) > HALF_DAY);
  if (!due.length) return;
  episodesRunning = true;
  try {
    for (const it of due) await checkEpisodes(it);
    if ((location.hash || '#/') === '#/') redrawItem();
  } finally { episodesRunning = false; }
}

// Estrenos: mes actual (0) y siguiente (1). Se descargan por partes y cada pestaña se pinta según llega lo suyo.
const estrenosLoading = {};
const estrenosPending = {};
const TAB_SOURCES = { todo: ['series', 'wd', 'orig', 'digital', 'cine', 'wiki', 'switch'], series: ['series'], peliculas: ['wd', 'orig', 'digital'], cines: ['cine', 'wiki'], juegos: ['switch'] };
const tabLoading = (off, tab) => !!estrenosLoading[off] && TAB_SOURCES[tab].some((k) => estrenosPending[off]?.[k]);
let estrenosPaint = () => {};
const EST_V = 5;
const estrenosOf = (off) => {
  const e = ctx.estrenosMonths?.[monthRange(Date.now(), off).key];
  return e?.v === EST_V ? e : null;
};
// Películas: originales de las plataformas (Wikipedia + Wikidata) y estrenos digitales, sin repetir.
const moviesOf = (e) => mergeCinema([...(e.originals ?? []), ...(e.platform ?? [])], (e.digital ?? []).map((x) => ({ ...x, digital: true })), e.cinema ?? []);
function loadEstrenos({ force = false, off = 0 } = {}) {
  const { key } = monthRange(Date.now(), off);
  const pk = [...ctx.platforms].sort().join(',');
  const e = estrenosOf(off);
  if (!force && e && e.pk === pk && Date.now() - e.checkedAt < (e.complete ? HALF_DAY : 10 * 60 * 1000)) return Promise.resolve(e);
  if (estrenosLoading[off]) return estrenosLoading[off];
  const next = { v: EST_V, month: key, pk, checkedAt: Date.now(), dayCache: e?.dayCache ?? {}, series: [], originals: [], platform: [], digital: [], cinema: [], games: [], complete: false };
  if (e && e.pk === pk) Object.assign(next, { series: e.series, originals: e.originals, platform: e.platform, digital: e.digital, cinema: e.cinema, games: e.games ?? [] });
  ctx.estrenosMonths = Object.fromEntries([...Object.entries(ctx.estrenosMonths ?? {}).filter(([k]) => k >= monthRange().key), [key, next]]);
  const save = () => store.setMeta('estrenosMonths', ctx.estrenosMonths);
  const pending = (estrenosPending[off] = { series: true, wd: true, orig: true, digital: true, cine: true, wiki: true, switch: true });
  const cinemaNow = () => cinemaBigOnly(next.cinemaDvd ?? [], next.cinemaWiki ?? [], [...(next.platform ?? []), ...(next.originals ?? [])]);
  const done = (k) => (p) => p.finally(() => { pending[k] = false; estrenosPaint(); });
  const now = Date.now();
  const parts = [
    done('series')(monthlySeries(fetcher, ctx.platforms, now, next.dayCache, off).then((r) => { next.series = r; })),
    done('wd')(monthlyFilms(fetcher, ctx.platforms, now, { offset: off }).then((r) => { next.platform = r.platform; next.cinema = cinemaNow(); })),
    done('orig')(monthlyPlatformOriginals(fetcher, ctx.platforms, now, off).then((r) => { next.originals = r; next.cinema = cinemaNow(); })),
    done('digital')(monthlyDigital(fetcher, now, off).then((r) => { next.digital = r; })),
    done('cine')(monthlyCinemaDvd(fetcher, now, off).then((r) => { next.cinemaDvd = r; next.cinema = cinemaNow(); })),
    done('wiki')(monthlyCinemaWiki(fetcher, now, { offset: off }).then((r) => { next.cinemaWiki = r; next.cinema = cinemaNow(); })),
    done('switch')(monthlySwitchGames(fetcher, now, off).then((r) => { next.games = r; })),
  ];
  const SOURCES = ['Series (TVMaze)', 'Películas de plataformas (Wikidata)', 'Películas originales (Wikipedia)', 'Digital (DVDsReleaseDates)', 'Cines (DVDsReleaseDates)', 'Cines (Wikipedia)', 'Juegos de Switch (eShop)'];
  estrenosLoading[off] = Promise.allSettled(parts).then(async (rs) => {
    next.complete = rs.every((r) => r.status === 'fulfilled');
    next.errors = rs.map((r, i) => (r.status === 'rejected' ? `${SOURCES[i]}: ${r.reason?.message ?? 'no respondió'}` : null)).filter(Boolean);
    await save();
    // Pósters de las películas que no traen (IMDb), poco a poco.
    for (const f of [...next.originals, ...next.platform, ...next.cinema, ...next.digital].filter((x) => x.imdb && !x.poster).slice(0, 80)) {
      try { f.poster = await imdbPoster(fetcher, f.imdb); } catch { /* sin póster */ }
    }
    await save();
    return next;
  }).finally(() => { estrenosLoading[off] = null; estrenosPaint(); });
  return estrenosLoading[off];
}

// Ficha de un estreno: póster, fecha, plataforma, sinopsis y «Añadir».
async function openEstrenoSheet(x, onDone, { hideable = false } = {}) {
  const r0 = estrenoToResult(x);
  const state = resultStates([r0])[x.key];
  // Temporada nueva de una serie que ya tienes: cuáles tienes y la opción de añadir solo la que falta.
  const seasons = !state && x.kind === 'series' && x.season > 1 ? ownedSeasons({ ...wantedFromResult(r0, { collection: '' }), season: null }, allItems()) : null;
  document.body.insertAdjacentHTML('beforeend', estrenoSheet(x, fmtDate, followedKeys().has(x.key), { hideable, seasons }));
  const sheet = document.getElementById('est-sheet');
  const close = () => { sheet.remove(); openSheetClose = null; };
  openSheetClose = close;
  sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('[data-close]')) close(); });
  const addBtn = sheet.querySelector('#est-add');
  if (state) { addBtn.textContent = state === 'owned' ? 'Ya lo tienes' : 'En Por descargar'; addBtn.disabled = true; }
  addBtn.onclick = () => { close(); openAddSheet(r0, onDone, { season: !!seasons?.length }); };
  sheet.querySelector('#est-hide')?.addEventListener('click', async () => {
    ctx.hiddenEst = [...(ctx.hiddenEst ?? []).filter((h) => hiddenKey(h) !== x.key), { key: x.key, title: x.title, kind: x.kind, date: x.date ?? null, poster: x.poster ?? null }];
    await store.setMeta('hiddenEst', ctx.hiddenEst);
    close();
    toast(`«${x.title}» ya no saldrá en Inicio`);
    onDone?.();
  });
  sheet.querySelector('#est-follow').onclick = async (e) => {
    const b = e.currentTarget;
    const on = await toggleFollowing(estrenoToResult(x));
    bumpHeart(b, on);
    b.querySelector('span').textContent = on ? 'Siguiendo' : 'Seguir y avisarme';
    onDone?.();
  };
  const syn = sheet.querySelector('#est-syn');
  try {
    const item = { id: `est:${x.key}`, kind: x.kind === 'series' ? 'series' : x.kind === 'game' ? 'game' : 'movie', title: x.alt?.[0] ?? x.title, altTitle: x.alt?.[0] ? x.title : null, year: x.year, collection: x.anime ? 'animes' : x.kind === 'series' ? 'series' : x.kind === 'game' ? 'juegos' : 'peliculas' };
    const d = await fetchDetails(item, x.tvmaze ? { source: 'tvmaze', id: x.tvmaze } : null, fetcher);
    if (!document.body.contains(sheet)) return;
    syn.textContent = d?.synopsis ?? 'Aún no hay sinopsis.';
    if (d?.genres?.length) sheet.querySelector('#est-gen').textContent = d.genres.slice(0, 4).join(' · ');
  } catch { syn.textContent = 'No se pudo cargar la sinopsis.'; }
}

const estrenoToResult = (x) => ({ key: x.key, title: x.title, alt: x.alt ?? [], year: x.year, type: x.kind === 'series' ? (x.anime ? 'anime' : 'series') : x.kind === 'game' ? 'game' : 'movie',
  imdb: x.imdb ?? null, poster: x.poster ?? null, date: x.date ?? null, season: x.season ?? null, tvmaze: x.tvmaze ?? null, anime: !!x.anime,
  where: x.where ?? x.platformName ?? null });

// ♡ Seguir / dejar de seguir. A una serie sin ID de TVMaze se le busca (para saber cuándo sale la temporada nueva).
const followedKeys = () => new Set((ctx.following ?? []).map((f) => f.key));
async function toggleFollowing(r) {
  const was = followedKeys().has(r.key);
  ctx.following = toggleFollow(ctx.following, r);
  await store.setMeta('following', ctx.following);
  toast(was ? `Ya no sigues «${r.title}»` : `Siguiendo «${r.title}»`);
  syncBackground();
  if (!was && (r.type === 'series' || r.type === 'anime') && !r.tvmaze) {
    try {
      const sh = await req(fetcher, `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(r.alt?.[0] ?? r.title)}&embed=seasons`);
      const t = new Date().toISOString().slice(0, 10);
      const known = Math.max(0, ...(sh?._embedded?.seasons ?? []).filter((x) => x.premiereDate && x.premiereDate <= t).map((x) => x.number));
      const f = ctx.following.find((x) => x.key === r.key);
      if (sh?.id && f) { f.tvmaze = sh.id; f.knownSeason = known; await store.setMeta('following', ctx.following); syncBackground(); }
    } catch { /* sin conexión: se intenta al volver a seguirla */ }
  }
  return !was;
}
const bumpHeart = (btn, on) => { btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on)); btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); };
// «Ya lo tienes» / «por descargar» de cada resultado. Se recuerda mientras no cambien tus listados ni Por descargar.
const stateCache = { sig: '', map: new Map() };
function resultStates(results) {
  const items = allItems();
  const sig = `${items.length}|${(ctx.wanted ?? []).map((w) => w.id).join(',')}`;
  if (stateCache.sig !== sig) { stateCache.sig = sig; stateCache.map.clear(); }
  let real = null, wantedIds = null;
  return Object.fromEntries(results.map((r) => {
    if (!stateCache.map.has(r.key)) {
      real ??= items.filter((i) => !i.wanted);
      wantedIds ??= new Set((ctx.wanted ?? []).map((w) => w.id));
      const w = wantedFromResult(r, { collection: '', season: r.type !== 'movie' && r.season > 1 });
      const plain = wantedFromResult(r, { collection: '' }).id;
      stateCache.map.set(r.key, wantedIds.has(w.id) || (!w.season && wantedIds.has(plain)) ? 'wanted' : markOwned([w], real).owned.length ? 'owned' : '');
    }
    return [r.key, stateCache.map.get(r.key)];
  }));
}

// Ajustes → Sitios de descarga.
let siteResults = {};
function paintSites(app) {
  app.innerHTML = sitesView(ctx.sites, siteResults);
  const save = async (list) => {
    ctx.sites = list;
    await store.setMeta('sites', list);
    syncBackground();
    paintSites(app);
  };
  app.querySelector('#site-add')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = app.querySelector('#site-url').value.trim();
    if (!v) return;
    const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    try { new URL(url.replace('{q}', 'x')); } catch { toast('Esa dirección no es válida'); return; }
    if (ctx.sites.some((s) => siteName(s) === siteName(url))) { toast('Ese sitio ya está'); return; }
    save([...ctx.sites, url]);
  });
  app.querySelectorAll('[data-site-del]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.siteDel);
    delete siteResults[ctx.sites[i]];
    save(ctx.sites.filter((_, k) => k !== i));
  }));
  app.querySelector('#sites-test')?.addEventListener('click', async () => {
    siteResults = Object.fromEntries(ctx.sites.map((s) => [s, { testing: true }]));
    paintSites(app);
    const wanted = ctx.wanted ?? [];
    await Promise.all(ctx.sites.map(async (s) => {
      const r = await testSite(s);
      if (r.ok) r.found = wanted.filter((w) => findOnPage(r.html, siteUrls(s, '').home, w)).map((w) => w.title);
      delete r.html;
      siteResults[s] = r;
      if (location.hash === '#/ajustes/sitios') paintSites(app);
    }));
  });
  app.querySelector('#sites-now')?.addEventListener('click', async () => {
    const N = nativePlugin();
    if (!N) { toast('Solo funciona en la app del teléfono'); return; }
    syncBackground();
    setTimeout(async () => { try { await N.checkNow(); toast('Revisando… si algo salió, te llega el aviso'); } catch { toast('No se pudo revisar'); } }, 1800);
  });
}

// «En tus sitios» en la ficha de Por descargar y al tocar un resultado del buscador.
// Lo encontrado se guarda 15 minutos, así volver a la ficha no repite las visitas.
const siteHits = new Map();
function paintSitesBox(el, item) {
  if (!el || !ctx.sites?.length || !['movie', 'series'].includes(item.kind)) return;
  const k = `${item.kind}|${siteKey(item.title)}|${item.year ?? ''}|${item.season ?? ''}|${ctx.sites.join(',')}`;
  el.dataset.k = k;
  let entry = siteHits.get(k);
  const draw = () => { if (el.isConnected) el.innerHTML = sitesBoxHtml(ctx.sites, entry.results); };
  if (!entry || Date.now() - entry.at > 15 * 60 * 1000) {
    entry = { at: Date.now(), results: {} };
    siteHits.set(k, entry);
    searchSites(ctx.sites, item, fetch, (r) => {
      entry.results[r.site] = r;
      const now = document.getElementById(el.id);
      if (now && now !== el && now.dataset.k === k) el = now; // la ficha se volvió a dibujar
      draw();
    });
  }
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ext]');
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    openExternal(a.href);
  });
  draw();
}
const resultItem = (r) => ({ title: r.title, alt: r.alt ?? [], year: r.year ?? null, kind: r.type === 'movie' ? 'movie' : 'series' });

// Avisos con la app cerrada: código nativo propio (tareas periódicas de Android). Se le pasa lo que tiene que vigilar.
const nativePlugin = () => window.Capacitor?.Plugins?.StashNative ?? null;
let syncTimer = null;
function syncBackground() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    const N = nativePlugin();
    if (!N) return;
    const byId = new Map(allItems().map((i) => [i.id, i]));
    const series = Object.entries(ctx.episodes)
      .filter(([id, e]) => e.running && e.tvmaze && byId.has(id))
      .map(([id, e]) => ({ id, title: byId.get(id).title, tvmaze: e.tvmaze, aired: e.aired ?? 0 }));
    const movies = (ctx.wanted ?? []).filter((w) => w.kind === 'movie').map((w) => {
      const r = ctx.releases[w.id];
      return { id: w.id, title: w.title, alt: w.alt ?? [], digital: r?.digital ?? null, confirmed: !!r?.digitalConfirmed };
    });
    const following = followStateForWorker(ctx.following);
    const upcoming = upcomingFollowed(ctx.following).slice(0, 8).map((f) => ({ title: f.title, date: f.date, kind: f.kind }));
    // Sitios de descarga: se vigila todo lo de «Por descargar» (películas y series).
    const watch = (ctx.wanted ?? []).map((w) => ({ id: w.id, title: w.title, alt: w.alt ?? [], year: w.year ?? 0, kind: w.kind, season: w.season ?? 0 }));
    const sites = ctx.sites ?? [];
    try { await N.sync({ state: JSON.stringify({ version: APP_VERSION, series, movies, following, upcoming, sites, watch }) }); } catch { /* sin código nativo (navegador) */ }
  }, 1500);
}

// Permiso de notificaciones (Android 13+): se pide una sola vez.
async function askNotifications() {
  const N = nativePlugin();
  if (!N || (await store.getFlag('notif-asked-native'))) return;
  await store.setFlag('notif-asked-native');
  try { await N.requestPermissions({ permissions: ['notifications'] }); } catch { /* se pueden activar en Ajustes de Android */ }
}

const DEFAULT_COL = { movie: 'peliculas', series: 'series', anime: 'animes', game: 'juegos' };
function openAddSheet(r, onDone, { season = false } = {}) {
  openSheet(addWantedSheet(season && r.season ? { ...r, title: `${r.title} – Temporada ${r.season}`, year: null } : r, COLLECTIONS, DEFAULT_COL[r.type] ?? 'peliculas'), () => {});
  const sheet = document.getElementById('action-sheet');
  if (r.type !== 'game') paintSitesBox(sheet.querySelector('#sitesbox'), { ...resultItem(r), ...(season && r.season ? { season: r.season } : {}) });
  const col = sheet.querySelector('#add-col'), colName = sheet.querySelector('#add-col-name');
  const folder = sheet.querySelector('#add-folder'), folderName = sheet.querySelector('#add-folder-name');
  let paths = [];
  const fillFolders = () => {
    paths = col.value === '__new' ? [] : folderPaths(ctx.collections[col.value]?.items ?? []);
    folder.innerHTML = folderOptions(paths);
    folderName.hidden = folder.value !== '__new';
  };
  col.onchange = () => { colName.hidden = col.value !== '__new'; if (!colName.hidden) colName.focus(); fillFolders(); };
  folder.onchange = () => { folderName.hidden = folder.value !== '__new'; };
  fillFolders();
  // openSheet cierra con cualquier botón: aquí los botones se manejan a mano.
  sheet.querySelectorAll('button').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!b.dataset.ok) { openSheetClose?.(); return; }
    let key = col.value;
    if (key === '__new') {
      const name = colName.value.trim();
      if (!name) { toast('Escribe el nombre de la colección nueva'); colName.focus(); return; }
      key = `c-${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || Date.now()}`;
      const custom = await store.getCustomCollections();
      if (!custom.some((c) => c.key === key)) {
        custom.push({ key, name, hue: [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7), icon: r.type === 'game' ? 'gamepad' : r.type === 'movie' ? 'film' : 'tv', custom: true });
        await store.setCustomCollections(custom);
      }
    }
    const path = folder.value === '__new' ? (folderName.value.trim() ? [folderName.value.trim()] : []) : folder.value === '' ? [] : paths[Number(folder.value)];
    const w = wantedFromResult(r, { collection: key, path, season });
    openSheetClose?.();
    await saveWanted((list) => [...list.filter((x) => x.id !== w.id), w]);
    toast(`Añadido a Por descargar${path.length ? ` › ${path.join(' › ')}` : ''}`);
    if (r.poster) {
      try {
        const blob = await imageLoader(r.poster, w);
        await store.setCover(w.id, { blob, source: 'poster' });
        coverUrls.set(w.id, URL.createObjectURL(blob));
      } catch { /* la carátula se buscará sola */ }
    }
    onDone?.();
  }));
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
        if (it.wanted) await saveWanted((list) => list.map((w) => (w.id === it.id ? { ...w, path } : w)));
        else await saveOverrides((o) => { o.moved = { ...o.moved, [it.id]: path }; });
        if (it.wanted) { const y = scrollY; route(); scrollTo(0, y); }
        toast(`Movido a ${path.join(' › ')}`);
      });
    } else if (b.dataset.act === 'delete') {
      openSheet(confirmSheet(it), async (c) => {
        if (!c.dataset.ok) return;
        if (it.wanted) { await saveWanted((list) => list.filter((w) => w.id !== it.id)); const y = scrollY; route(); scrollTo(0, y); }
        else await saveOverrides((o) => { o.deleted = [...new Set([...(o.deleted ?? []), it.id])]; });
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
  document.documentElement.dataset.glass = ctx.glass ? 'on' : 'off';
  const bg = ctx.glass ? (t === 'dark' ? '#000000' : '#ffffff') : (t === 'dark' ? '#111214' : '#f4f4f6');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg);
}

const viewOpts = (extra = {}) => ({ watch: ctx.watch, progress: progressOf, ...extra });

async function saveWatch(id, w) {
  ctx.watch = { ...ctx.watch, [id]: w };
  if (!w.seen && !w.seasons.length) delete ctx.watch[id];
  await store.setWatch(ctx.watch);
}

// Arreglos de una sola vez de versiones anteriores (cada uno con su marca, no se repiten).
async function runMigrations() {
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
  // Los títulos que ahora tienen nombre alternativo vuelven a buscar carátula y ficha si antes no encontraron nada.
  if (!(await store.getFlag('alt-retry-v1'))) {
    for (const it of allItems().filter((i) => i.altTitle)) {
      if ((await store.getCover(it.id))?.source === 'none') await store.clearCover(it.id);
      if ((await store.getDetails(it.id))?.empty) await store.clearDetails(it.id);
    }
    await store.setFlag('alt-retry-v1');
  }
  // covers-v7: nuevas búsquedas (sagas, «Movie 01», secuelas con subtítulo, webs de programas): se reintenta lo que no tenía.
  if (!(await store.getFlag('covers-v7'))) {
    for (const it of allItems().filter((i) => i.kind === 'program' || (i.kind === 'movie' && ((i.path?.length ?? 0) > 0 || searchTitles(i.title).length)))) {
      if ((await store.getCover(it.id))?.source === 'none') await store.clearCover(it.id);
    }
    await store.setFlag('covers-v7');
  }
  // covers-v8: AniList y Kitsu también para películas (las de anime, como Detective Conan).
  if (!(await store.getFlag('covers-v8'))) {
    for (const it of allItems().filter((i) => i.kind === 'movie')) {
      if ((await store.getCover(it.id))?.source === 'none') await store.clearCover(it.id);
    }
    await store.setFlag('covers-v8');
  }
  // covers-v9: películas «Movie N» por número y programas sueltos en Programas.
  if (!(await store.getFlag('covers-v9'))) {
    for (const it of allItems().filter((i) => i.kind === 'program' || (i.kind === 'movie' && /\bMovie \d+/i.test(i.title)))) {
      if ((await store.getCover(it.id))?.source === 'none') await store.clearCover(it.id);
    }
    await store.setFlag('covers-v9');
  }
  // covers-imdb: las películas con carátula de AniList, Kitsu o Wikipedia se buscan de nuevo, ahora IMDb primero.
  if (!(await store.getFlag('covers-imdb-v1'))) {
    for (const it of allItems().filter((i) => i.kind === 'movie' && !i.wanted)) {
      const c = await store.getCover(it.id);
      if (c && c.source !== 'manual' && !IMDB_SOURCES.has(c.source)) await store.clearCover(it.id);
    }
    await store.setFlag('covers-imdb-v1');
  }
  // covers-imdb-v2: lo que quedó «no encontrada» (películas y series con año) se busca otra vez: ahora IMDb por año.
  if (!(await store.getFlag('covers-imdb-v2'))) {
    for (const it of allItems().filter((i) => (i.kind === 'movie' || i.kind === 'series') && i.year && !i.wanted)) {
      const c = await store.getCover(it.id);
      if (c?.source === 'none') await store.clearCover(it.id);
    }
    await store.setFlag('covers-imdb-v2');
  }
}

async function boot() {
  ctx.version = await currentVersion();
  ctx.theme = await store.getTheme();
  ctx.glass = await store.getMeta('glass', false);
  applyTheme();
  darkMq?.addEventListener?.('change', applyTheme);
  [ctx.watch, ctx.favs, ctx.news, ctx.releases, ctx.episodes, ctx.sagaGaps, ctx.platforms, ctx.sites, ctx.hiddenEst, ctx.estrenosMonths, ctx.following] = await Promise.all([
    store.getWatch(), store.getFavs(), store.getNews(), store.getMeta('releases', {}), store.getMeta('episodes', {}), store.getMeta('sagaGaps', {}),
    store.getMeta('platforms', DEFAULT_PLATFORMS), store.getMeta('sites', DEFAULT_SITES), store.getMeta('hiddenEst', []), store.getMeta('estrenosMonths', {}), store.getMeta('following', []),
  ]);
  navigator.storage?.persist?.().catch(() => {});
  await reloadCollections();
  if (!Object.keys(ctx.collections).length) {
    app.innerHTML = '<main><p class="empty">Preparando tu catálogo…</p></main>';
    try { await firstRun(); } catch (e) { app.innerHTML = `<main><p class="empty">No se pudieron leer los listados incluidos. ${e.message}</p></main>`; return; }
    await reloadCollections();
  } else {
    ctx.staleLists = await upgradeCatalog();
    await reloadCollections();
    if (ctx.staleLists.length) {
      const names = ctx.staleLists.map((k) => COLLECTIONS.find((c) => c.key === k)?.name ?? k).join(', ');
      setTimeout(() => toast(`Vuelve a cargar el .lst de ${names} para aplicar las mejoras`), 800);
    }
  }
  nav.visit(location.hash || '#/');
  addEventListener('hashchange', onHashChange);
  route(); // primero se dibuja: lo demás (carátulas guardadas, arreglos de versiones viejas) llega justo después
  await runMigrations();
  await preloadCovers();
  paintCovers(app);
  // Inicio elige la portada de cada colección al dibujarse: si se dibujó antes de cargarlas, se repinta.
  if (!location.hash || location.hash === '#/') route();
  if (await checkOwned()) route();
  startCovers();
  addEventListener('online', startCovers);
  setTimeout(() => { refreshReleases(); refreshEpisodes(); syncBackground(); askNotifications(); checkNewVersion(); clearOldDownload(); }, 4000);
  addEventListener('online', () => { refreshReleases(); refreshEpisodes(); });
}

// Todas las carátulas guardadas se cargan de golpe al abrir: pintar es instantáneo.
async function preloadCovers() {
  for (const [id, c] of Object.entries(await store.loadAllCovers())) {
    if (c?.blob && !coverUrls.has(id)) coverUrls.set(id, URL.createObjectURL(c.blob));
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

// Dónde se estrena: «Cines», «Digital» o la plataforma (Netflix, Prime Video…).
const whereOf = (x) => (x.where ?? (x.platform ? platformName(x.platform) : x.digital ? 'Digital' : x.kind === 'game' ? 'Switch' : x.kind === 'movie' ? 'Cines' : null));
// El título de un estreno guardado solo por su clave (ocultos de versiones anteriores).
function whatIsKey(key) {
  for (const off of [0, 1]) {
    const e = estrenosOf(off);
    const x = e && [...(e.cinema ?? []), ...moviesOf(e), ...(e.series ?? [])].find((y) => y.key === key);
    if (x) return x.title;
  }
  return 'Estreno';
}
function whereByKey(key) {
  for (const off of [0, 1]) {
    const e = estrenosOf(off);
    if (!e) continue;
    if ((e.cinema ?? []).some((x) => x.key === key)) return 'Cines';
    const m = moviesOf(e).find((x) => x.key === key) ?? (e.series ?? []).find((x) => x.key === key);
    if (m) return whereOf(m);
  }
  return null;
}
// «No me interesa»: antes se guardaba solo la clave; ahora el estreno (para verlo en Ajustes → Ocultos).
const hiddenKey = (h) => (typeof h === 'string' ? h : h?.key);
// Estrenos que se ven en Inicio (Próximos estrenos y Siguiendo): al tocar uno se abre su ficha.
const homeEst = new Map();
const homeUpcoming = new Set(); // los de «Próximos estrenos» (se pueden ocultar con «No me interesa»)
const rememberEst = (list) => { for (const x of list) if (x.key) homeEst.set(x.key, x); return list; };
function homeEstrenosHtml() {
  const today = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const films = [0, 1].flatMap((off) => { const e = estrenosOf(off); return e ? [...(e.cinema ?? []).map((x) => ({ ...x, where: 'Cines' })), ...moviesOf(e).map((x) => ({ ...x, where: whereOf(x) }))] : []; })
    .filter((x) => x.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const withPoster = films.filter((x) => x.poster);
  const hidden = new Set((ctx.hiddenEst ?? []).map(hiddenKey));
  const shown = (withPoster.length >= 6 ? withPoster : films).filter((x) => !hidden.has(x.key));
  const list = shown.slice(0, 14);
  for (const x of list) homeUpcoming.add(x.key);
  return estrenosRowHtml(rememberEst(list), 'Próximos estrenos');
}

function episodesHomeHtml(byId) {
  const list = Object.entries(ctx.episodes).filter(([id, e]) => e.newCount > 0 && byId.has(id));
  if (!list.length) return '';
  return `<div class="news"><div class="nhead"><b>Episodios nuevos</b></div>${list.map(([id, e]) => `<a class="nrow eprow" href="#/i/${encodeURIComponent(id)}">
    <span>${esc(byId.get(id).title)}</span><small>${e.newCount === 1 ? '1 nuevo' : `${e.newCount} nuevos`}: ${esc(e.newList.join(', '))}</small></a>`).join('')}</div>`;
}

// «¿Qué me falta de esta saga?» dentro de una carpeta de películas.
const sagaName = (n) => n.replace(/^(saga|colecci[oó]n|trilog[ií]a|franquicia)\s+(de\s+)?/i, '').replace(/\s*[([].*$/, '').trim();
function mountSagaGaps(def, prefix, items, stKey) {
  const main = app.querySelector('main');
  if (!main) return;
  main.insertAdjacentHTML('beforeend', '<div id="saga"></div>');
  const box = main.querySelector('#saga');
  const wantedKeys = () => new Set((ctx.wanted ?? []).flatMap((w) => [w.imdb, strictKey(w.title)]).filter(Boolean));
  const paint = () => {
    const st = ctx.sagaGaps[stKey];
    const view = st && !st.loading ? { ...st, list: st.list.map((f) => ({ ...f, wanted: wantedKeys().has(f.imdb) || wantedKeys().has(strictKey(f.title)) })) } : st;
    box.innerHTML = sagaGapsHtml(view);
    box.querySelector('#saga-check')?.addEventListener('click', run);
    box.querySelectorAll('[data-gap]').forEach((b) => b.addEventListener('click', async () => {
      const f = ctx.sagaGaps[stKey].list[Number(b.dataset.gap)];
      const r = { key: f.imdb ? `imdb:${f.imdb}` : `wd:${strictKey(f.title)}`, title: f.title, year: f.year, type: 'movie', imdb: f.imdb, alt: [] };
      await saveWanted((list) => [...list.filter((w) => w.id !== wantedFromResult(r, { collection: def.key }).id), wantedFromResult(r, { collection: def.key, path: prefix })]);
      toast(`«${f.title}» añadido a Por descargar`);
      redrawItem();
    }));
  };
  const run = async () => {
    ctx.sagaGaps[stKey] = { loading: true };
    paint();
    try {
      const list = await sagaMissing(sagaName(prefix[prefix.length - 1]), items.filter((i) => !i.wanted), fetcher);
      ctx.sagaGaps[stKey] = { list: [...list], found: list.found !== false, checkedAt: Date.now() };
    } catch {
      ctx.sagaGaps[stKey] = null;
      toast('No se pudo buscar la saga. Revisa tu conexión.');
    }
    await store.setMeta('sagaGaps', ctx.sagaGaps);
    paint();
  };
  paint();
}

const allItems = () => Object.values(ctx.collections).flatMap((c) => c.items);

function route() {
  routeInner();
  updateTabbar();
  paintCovers(app);
}
function routeInner() {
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
    if (folder && !/^\d{4}/.test(folder.name) && items.some((i) => i.kind === 'movie')) mountSagaGaps(def, prefix, items, stKey);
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
    const isMovieWanted = it.wanted && it.kind === 'movie';
    app.innerHTML = itemView(it, ctx.backTo ?? `#/c/${it.collection}`, {
      watch: w, progress: progressOf(it, w), fav: ctx.favs.includes(it.id), details: detCache.get(it.id),
      releaseHtml: isMovieWanted ? releaseBoxHtml(ctx.releases[it.id], fmtDate, true) : '',
      episodesHtml: episodeCandidate(it) ? episodesBoxHtml(ctx.episodes[it.id], fmtDate) : '',
    });
    if (isMovieWanted && !ctx.releases[it.id]) refreshReleases({ only: it.id });
    if (it.wanted) {
      const wd = (ctx.wanted ?? []).find((x) => x.id === it.id);
      paintSitesBox(app.querySelector('#sitesbox'), { title: wd?.title ?? it.title, alt: wd?.alt ?? (it.altTitle ? [it.altTitle] : []), year: it.year, kind: it.kind, ...(wd?.season ? { season: wd.season } : {}) });
    }
    if (episodeCandidate(it) && Date.now() - (ctx.episodes[it.id]?.checkedAt ?? 0) > HALF_DAY) {
      checkEpisodes(it).then(() => { if (onItem(it.id) && (ctx.episodes[it.id]?.newCount || ctx.episodes[it.id]?.next)) redrawItem(); });
    }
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
    app.querySelector('#seen')?.addEventListener('click', async () => { await saveWatch(it.id, toggleSeen(it, ctx.watch[it.id])); redraw(); });
    app.querySelector('#fav')?.addEventListener('click', async () => {
      ctx.favs = ctx.favs.includes(it.id) ? ctx.favs.filter((x) => x !== it.id) : [it.id, ...ctx.favs];
      await store.setFavs(ctx.favs);
      redraw();
    });
    app.querySelector('#unwant')?.addEventListener('click', async () => {
      await saveWanted((list) => list.filter((w) => w.id !== it.id));
      await store.clearCover(it.id);
      toast(`«${it.title}» quitado de Por descargar`);
      goBack(ctx.backTo ?? '#/por-descargar');
    });
    app.querySelectorAll('[data-sseen]').forEach((b) => {
      b.onclick = async () => { await saveWatch(it.id, toggleSeason(it, ctx.watch[it.id], Number(b.dataset.sseen))); redraw(); };
    });
    paintCovers(app);
    return;
  } else if (h.startsWith('#/buscar')) {
    const st = (ctx.onlineState ??= { q: '', type: 'all', results: null });
    app.innerHTML = searchView(st);
    const out = app.querySelector('#oresults');
    const stateOf = () => {
      const real = allItems().filter((i) => !i.wanted);
      const wantedIds = new Set((ctx.wanted ?? []).map((w) => w.id));
      return Object.fromEntries((st.results ?? []).map((r) => {
        const w = wantedFromResult(r, { collection: '' });
        return [r.key, wantedIds.has(w.id) ? 'wanted' : markOwned([w], real).owned.length ? 'owned' : ''];
      }));
    };
    const draw = () => { if (st.results) out.innerHTML = onlineResultsHtml(st.results, stateOf(), followedKeys()); };
    const run = async () => {
      st.q = app.querySelector('#oq').value.trim();
      if (!st.q) return;
      out.innerHTML = '<p class="empty">Buscando…</p>';
      try { st.results = await searchOnline(st.q, st.type, fetcher); draw(); }
      catch { out.innerHTML = '<p class="empty">No se pudo buscar. Revisa tu conexión.</p>'; }
    };
    app.querySelector('#oform').addEventListener('submit', (e) => { e.preventDefault(); app.querySelector('#oq').blur(); run(); });
    app.querySelector('.filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-otype]');
      if (!b) return;
      st.type = b.dataset.otype;
      app.querySelectorAll('[data-otype]').forEach((x) => x.classList.toggle('on', x === b));
      if (st.q) run();
    });
    out.addEventListener('click', async (e) => {
      const fav = e.target.closest('[data-fav]');
      if (fav) {
        const r = st.results.find((x) => x.key === fav.dataset.fav);
        if (r) bumpHeart(fav, await toggleFollowing(r));
        return;
      }
      const b = e.target.closest('[data-res]');
      if (!b) return;
      const r = st.results[Number(b.dataset.res)];
      const s0 = stateOf()[r.key];
      if (s0 === 'owned') return toast(`Ya tienes «${r.title}»`);
      if (s0 === 'wanted') return toast('Ya está en Por descargar');
      openAddSheet(r, draw);
    });
    draw();
    if (st.q && !st.results) run();
  } else if (h === '#/estadisticas') {
    app.innerHTML = statsView(collectionStats(allItems(), ctx.watch, COLLECTIONS.map((c) => [c.key, c.name])));
  } else if (h === '#/siguiendo') {
    const draw = () => {
      const all = allItems();
      const cont = shelfHtml('Seguir viendo', continueWatching(all, ctx.watch).slice(0, 12), viewOpts());
      app.innerHTML = followingView(upcomingFollowed(ctx.following).concat((ctx.following ?? []).filter((f) => f.date && f.date < new Date().toISOString().slice(0, 10))), fmtDate, cont);
      app.querySelectorAll('[data-follow]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const f = ctx.following.find((x) => x.key === b.dataset.follow);
        if (f) { await toggleFollowing({ key: f.key, title: f.title }); draw(); }
      }));
      app.querySelectorAll('[data-fkey]').forEach((row) => {
        const open = () => { const f = ctx.following.find((x) => x.key === row.dataset.fkey); if (f) openEstrenoSheet(f, draw); };
        row.addEventListener('click', open);
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
      });
    };
    draw();
  } else if (h.startsWith('#/estrenos')) {
    const st = (ctx.estState ??= { tab: 'todo', off: 0 });
    if (!TAB_SOURCES[st.tab]) st.tab = 'todo';
    app.innerHTML = estrenosView(st, monthRange(Date.now(), st.off).label, ctx.platforms.map(platformName));
    const out = app.querySelector('#est-list');
    const today = new Date().toISOString().slice(0, 10);
    const named = (l) => (l ?? []).map((x) => ({ ...x, platformName: x.platform ? platformName(x.platform) : x.digital ? 'Digital' : x.kind === 'game' ? 'Switch' : null }));
    const lists = () => { const e = estrenosOf(st.off) ?? {}; return { series: named(e.series), peliculas: named(moviesOf(e)), cines: named(e.cinema), juegos: named(e.games) }; };
    const all = () => { const l = lists(); return [...l.series, ...l.peliculas, ...l.cines, ...l.juegos]; };
    const paint = () => {
      if (!location.hash.startsWith('#/estrenos')) return;
      const l = lists();
      const secs = st.tab === 'todo' ? [['Series y temporadas nuevas', l.series], ['Películas', l.peliculas], ['Cines', l.cines], ['Juegos de Switch', l.juegos]]
        : [[ESTRENO_TABS.find(([v]) => v === st.tab)[1], l[st.tab]]];
      const flat = secs.flatMap(([, x]) => x);
      const loadingTab = tabLoading(st.off, st.tab);
      if (!flat.length && loadingTab) { out.innerHTML = '<p class="empty">Buscando estrenos…</p>'; return; }
      const e = estrenosOf(st.off);
      const y = scrollY;
      out.innerHTML = estrenosListHtml(secs, resultStates(flat.map(estrenoToResult)), fmtDate, today, followedKeys())
        + (loadingTab ? '<p class="empty">Buscando más estrenos…</p>' : !estrenosLoading[st.off] && e?.errors?.length
          ? `<div class="srcerr"><b>No respondieron:</b>${e.errors.map((m) => `<small>${esc(m)}</small>`).join('')}<button class="btn ghost" id="est-retry">Reintentar</button></div>` : '');
      out.querySelector('#est-retry')?.addEventListener('click', () => { loadEstrenos({ force: true, off: st.off }).catch(() => {}); paint(); });
      scrollTo(0, y);
    };
    estrenosPaint = paint;
    app.querySelector('.filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-etab]');
      if (!b) return;
      st.tab = b.dataset.etab;
      app.querySelectorAll('[data-etab]').forEach((x) => x.classList.toggle('on', x === b));
      paint();
    });
    app.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
      st.off = Number(b.dataset.month);
      route();
    }));
    out.addEventListener('click', async (e) => {
      const fol = e.target.closest('[data-follow]');
      if (fol) {
        const x = all().find((i) => i.key === fol.dataset.follow);
        if (x) bumpHeart(fol, await toggleFollowing(estrenoToResult(x)));
        return;
      }
      const add = e.target.closest('[data-est]');
      const row = e.target.closest('[data-estrow]');
      const x = all().find((i) => i.key === (add?.dataset.est ?? row?.dataset.estrow));
      if (!x) return;
      if (add) openAddSheet(estrenoToResult(x), paint); else openEstrenoSheet(x, paint);
    });
    paint();
    loadEstrenos({ off: st.off }).catch(() => {});
  } else if (h.startsWith('#/por-descargar')) {
    const groups = COLLECTIONS.map((c) => [c.name, (ctx.collections[c.key]?.items ?? []).filter((i) => i.wanted)]).filter(([, l]) => l.length);
    app.innerHTML = wantedView(groups, (it) => releaseLine(it));
    paintCovers(app);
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
  } else if (h === '#/ajustes/listados') {
    app.innerHTML = listsView(ctx.collections);
  } else if (h === '#/ajustes/sitios') {
    paintSites(app);
  } else if (h === '#/ajustes/ocultos') {
    const list = (ctx.hiddenEst ?? []).map((x) => (typeof x === 'string' ? { key: x, title: whatIsKey(x) } : x));
    app.innerHTML = hiddenView(list, fmtDate);
    app.querySelector('main').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-unhide], #unhide-all');
      if (!b) return;
      ctx.hiddenEst = b.id === 'unhide-all' ? [] : (ctx.hiddenEst ?? []).filter((x) => hiddenKey(x) !== b.dataset.unhide);
      await store.setMeta('hiddenEst', ctx.hiddenEst);
      toast(b.id === 'unhide-all' ? 'Todos vuelven a salir en Inicio' : 'Vuelve a salir en Inicio');
      route();
    });
  } else if (h === '#/ajustes/eliminados') {
    app.innerHTML = removedView(null);
    store.loadAll().then((raw) => {
      if (location.hash !== '#/ajustes/eliminados') return;
      const byId = new Map(Object.values(raw).flatMap((c) => c.items ?? []).map((i) => [i.id, i]));
      const names = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c.name]));
      app.innerHTML = removedView((ctx.overrides?.deleted ?? []).map((id) => ({ id, item: byId.get(id), col: names[byId.get(id)?.collection] ?? '' })));
      paintCovers(app);
      app.querySelector('main').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-restore], #restore-all');
        if (!b) return;
        await saveOverrides((o) => { o.deleted = b.id === 'restore-all' ? [] : (o.deleted ?? []).filter((id) => id !== b.dataset.restore); });
        toast(b.id === 'restore-all' ? 'Títulos restaurados' : 'Título restaurado');
        route();
      });
    });
  } else if (h.startsWith('#/ajustes')) {
    const page = h.split('/')[2] ?? '';
    app.innerHTML = settingsView({ ...ctx, version: ctx.version, health: ctx.health, removedCount: ctx.overrides?.deleted?.length ?? 0, hiddenCount: (ctx.hiddenEst ?? []).length, platformsAll: PLATFORMS }, page);
    app.querySelector('#restore-hidden')?.addEventListener('click', async () => {
      ctx.hiddenEst = [];
      await store.setMeta('hiddenEst', []);
      toast('Los estrenos ocultos vuelven a salir en Inicio');
      route();
    });
    // Ajustes → Plataformas: una debajo de otra, quitar, y buscar para añadir.
    const pq = app.querySelector('#plat-q');
    if (pq) {
      const fill = () => { app.querySelector('#plat-add').innerHTML = platformAddHtml(PLATFORMS, ctx.platforms, pq.value); };
      const save = async (list, msg) => {
        ctx.platforms = list;
        await store.setMeta('platforms', list);
        toast(msg);
        const y = scrollY; route(); scrollTo(0, y);
      };
      pq.addEventListener('input', fill);
      fill();
      app.querySelector('main').addEventListener('click', (e) => {
        const add = e.target.closest('[data-plat-add]'), del = e.target.closest('[data-plat-del]');
        if (add) save([...ctx.platforms, add.dataset.platAdd], `${platformName(add.dataset.platAdd)} añadida`);
        if (del) save(ctx.platforms.filter((k) => k !== del.dataset.platDel), `${platformName(del.dataset.platDel)} quitada`);
      });
    }
    app.querySelector('#restore-removed')?.addEventListener('click', async () => { await saveOverrides((o) => { o.deleted = []; }); toast('Títulos restaurados'); });
    coverRows().then((rows) => {
      const el = document.getElementById('cover-progress');
      if (!el) return;
      ctx.coverCounts = { con: rows.filter((r) => r.state === 'descargada' || r.state === 'manual').length, total: rows.length };
      el.textContent = `${ctx.coverCounts.con.toLocaleString("es")} de ${ctx.coverCounts.total.toLocaleString("es")} con carátula`;
    });
    const detItems = allItems().filter((i) => i.kind !== 'tool' && !i.wanted);
    store.countDetails(new Set(detItems.map((i) => i.id))).then((n) => {
      const el = document.getElementById('det-progress');
      if (el) el.textContent = `${n} de ${detItems.length} títulos con ficha descargada`;
    });
    app.querySelectorAll('[data-theme-opt]').forEach((b) => {
      b.onclick = async () => { ctx.theme = b.dataset.themeOpt; applyTheme(); await store.setTheme(ctx.theme); route(); };
    });
    const exp = app.querySelector('#backup-export'); if (exp) exp.onclick = exportBackup;
    const bf = app.querySelector('#backup-file'); if (bf) bf.onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await importBackup(f); };
    const uc = app.querySelector('#update-check');
    paintUpdate();
    app.querySelector('#glass-toggle')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      ctx.glass = !ctx.glass;
      b.classList.toggle('on', ctx.glass);
      b.setAttribute('aria-checked', String(ctx.glass));
      applyTheme();
      await store.setMeta('glass', ctx.glass);
    });
    // Desde el aviso «Actualizar» de Inicio: busca y empieza a descargar sola.
    if (uc && upd.act === 'check' && (ctx.update?.available || ctx.autoUpdate)) runUpdateCheck({ auto: !!ctx.autoUpdate });
    ctx.autoUpdate = false;
    const st = app.querySelector('#sources-test'); if (st) st.onclick = runSourcesTest;
  } else {
    const items = allItems();
    const byId = new Map(items.map((i) => [i.id, i]));
    const thumbs = Object.fromEntries(COLLECTIONS.map((c) => [c.key, (ctx.collections[c.key]?.items ?? []).find((i) => coverUrls.has(i.id))?.id]));
    estrenosPaint = () => {
      const el = document.getElementById('home-estrenos');
      if (!el) return;
      const html = homeEstrenosHtml();
      if (el.dataset.html === html) return; // nada cambió: no se toca (ni se pierde el desplazamiento)
      const x = el.querySelector('.shelf')?.scrollLeft ?? 0;
      el.innerHTML = html;
      el.dataset.html = html;
      const sh = el.querySelector('.shelf');
      if (sh && x) sh.scrollLeft = x;
    };
    if (navigator.onLine !== false) { loadEstrenos().catch(() => {}); loadEstrenos({ off: 1 }).catch(() => {}); }
    app.innerHTML = homeView(ctx.collections, {
      thumbs, estrenosHtml: homeEstrenosHtml(),
      intro: !ctx.introDone, news: null /* sin «Novedades del último listado» en Inicio */, pendingCount: pendingItems(items.filter((i) => !i.wanted)).length, wantedCount: (ctx.wanted ?? []).length,
      favsHtml: shelfHtml('Favoritos', ctx.favs.map((id) => byId.get(id)).filter(Boolean), viewOpts()),
      // Sin avisos en Inicio: la versión nueva está en Ajustes y los episodios nuevos en Siguiendo.
    });
    ctx.introDone = true;
    app.querySelector('#update-go')?.addEventListener('click', () => { ctx.autoUpdate = true; });
    app.querySelector('main')?.addEventListener('click', (e) => {
      const c = e.target.closest('.card[data-ekey]');
      const x = c && homeEst.get(c.dataset.ekey);
      if (!x) return; // el título de la fila sigue llevando a Estrenos / Siguiendo
      e.preventDefault();
      const inUpcoming = !!c.closest('#home-estrenos');
      openEstrenoSheet(x, () => { const y = scrollY; route(); scrollTo(0, y); }, { hideable: inUpcoming && homeUpcoming.has(x.key) });
    });
    const gq = app.querySelector('#gq'), out = app.querySelector('#home-results'), body = app.querySelector('#home-body');
    gq.addEventListener('input', () => {
      const q = gq.value.trim();
      out.hidden = !q; body.hidden = !!q;
      if (!q) return;
      const list = searchAll(ctx.collections, q).slice(0, 60);
      out.innerHTML = gridHtml(list, viewOpts({ flat: true, withCollection: true, emptyText: 'No lo tienes en ningún listado.' }))
        + `<p class="foot"><button class="btn ghost" id="go-online">Buscar «${esc(q)}» en internet</button></p>`;
      out.querySelector('#go-online').onclick = () => { ctx.onlineState = { q, type: 'all', results: null }; location.hash = '#/buscar'; };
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

// Un listado nuevo reemplaza el de su colección entera. Si la colección tenía varias partes y solo llega una, se pregunta.
function askReplace(collection, others) {
  const name = COLLECTIONS.find((c) => c.key === collection)?.name ?? collection;
  return new Promise((resolve) => {
    document.getElementById('action-sheet')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div class="sheet" id="action-sheet" role="alertdialog" aria-label="Reemplazar listado"><div>
      <strong>${esc(name)} tenía ${others.length + 1} archivos</strong>
      <p class="lede">Si este archivo trae toda la colección, reemplaza todo y no saldrán títulos repetidos. Si es solo una parte, se cambia solo esa.</p>
      <button class="btn" data-r="all">Reemplazar todo ${esc(name)}</button>
      <button class="btn ghost" data-r="part">Solo esta parte</button></div></div>`);
    const sheet = document.getElementById('action-sheet');
    const done = (v) => { sheet.remove(); if (openSheetClose === close) openSheetClose = null; resolve(v); };
    const close = () => done(false);
    openSheetClose = close;
    sheet.addEventListener('click', (e) => { if (e.target === sheet) return close(); const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === 'all'); });
  });
}

async function importFiles(files) {
  const names = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c.name]));
  const inBatch = {};
  for (const f of files) { const c = collectionFromFilename(f.name); if (c) inBatch[c] = (inBatch[c] ?? 0) + 1; }
  const touched = new Set();
  const decideReplace = async (col, others) => {
    if (touched.has(col)) return false; // otra parte del mismo envío: se suma
    touched.add(col);
    if (!others.length || (inBatch[col] ?? 0) > 1) return true;
    return askReplace(col, others);
  };
  for (const f of files) {
    try {
      const r = await importLst({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, store, chooseCollection, decideReplace);
      if (r.ok) {
        for (const [o, n] of r.renamedMap ?? []) if (coverUrls.has(o)) { coverUrls.set(n, coverUrls.get(o)); coverUrls.delete(o); }
        const n = (r.news?.added.length ?? 0) + (r.news?.grown.length ?? 0);
        toast(`${names[r.collection]} actualizado: ${r.items} títulos${n ? ` · ${n} con novedades` : ''}${r.renamed ? ` · ${r.renamed} renombrados conservan lo tuyo` : ''}`);
      }
      else if (r.reason === 'no-es-listado') toast(`"${f.name}" no parece un listado .lst`);
    } catch (e) {
      toast(`No se pudo cargar "${f.name}": ${e.message}`);
    }
  }
  await reloadCollections();
  ctx.news = await store.getNews();
  ctx.watch = await store.getWatch();
  ctx.favs = await store.getFavs();
  ctx.episodes = await store.getMeta('episodes', {});
  await checkOwned();
  route();
  startCovers();
}
ctx.importFiles = importFiles;

// Copia de seguridad (archivo JSON). En el teléfono se comparte (Drive, WhatsApp, Archivos…); en el navegador se descarga.
const blobToText = (b) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(b); });
const textToBlob = async (t) => (await fetch(t)).blob();

async function exportBackup() {
  const text = JSON.stringify(await store.exportBackup(blobToText));
  const name = `stash-copia-${new Date().toISOString().slice(0, 10)}.json`;
  const N = nativePlugin();
  try {
    if (N) { await N.shareText({ name, text, title: 'Copia de Stash' }); return; }
  } catch (e) { if (!/cancel/i.test(e?.message ?? '')) toast('No se pudo compartir la copia'); return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
  toast('Copia guardada');
}

async function importBackup(file) {
  try {
    await store.importBackup(JSON.parse(await file.text()), textToBlob);
  } catch { toast('Ese archivo no es una copia de Stash'); return; }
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

// Al abrir: si hay versión nueva sale un aviso en Inicio (y la notificación la pone el runner).
async function checkNewVersion() {
  const res = await checkForUpdate(ctx.version, fetcher);
  if (!res?.available) return;
  ctx.update = res;
  if ((location.hash || '#/') === '#/') redrawItem();
}

// ¿Esa versión ya se descargó? (se cerró el instalador sin querer): entonces solo falta instalar.
async function downloadedVersion() {
  try { return (await apkPlugin()?.downloaded?.())?.version || null; } catch { return null; }
}
// Cuadro de actualización de Ajustes: el botón de la derecha cambia (Buscar → Descargar → % → Instalar) y el texto
// de la izquierda explica; así el cuadro no cambia de tamaño. El estado se conserva al salir y volver a Ajustes.
let upd = { text: 'Busca si hay una versión nueva', btn: 'Buscar', act: 'check', pct: null, res: null };
function paintUpdate() {
  const out = document.getElementById('update-result'), b = document.getElementById('update-check');
  if (!out || !b) return;
  out.textContent = upd.text;
  b.textContent = upd.pct != null ? `${upd.pct} %` : upd.btn;
  b.classList.toggle('prog', upd.pct != null);
  b.classList.toggle('go', upd.act === 'download' || upd.act === 'install');
  b.style.setProperty('--p', `${Math.max(0, upd.pct ?? 0)}%`);
  b.setAttribute('aria-busy', String(upd.act === 'busy'));
  b.onclick = () => {
    if (upd.act === 'check') runUpdateCheck();
    else if (upd.act === 'download') downloadUpdate(upd.res);
    else if (upd.act === 'install') installUpdate();
  };
}
const setUpd = (o) => { upd = { ...upd, pct: null, ...o }; paintUpdate(); };
async function runUpdateCheck({ auto = false } = {}) {
  setUpd({ text: 'Buscando…', act: 'busy' });
  const res = await checkForUpdate(ctx.version, fetcher);
  if (res?.error) return setUpd({ text: res.error === 'sin-conexion' ? 'Sin conexión. Inténtalo con internet.' : 'No se pudo leer la última versión. Inténtalo más tarde.', btn: 'Buscar', act: 'check' });
  if (!res?.available) return setUpd({ text: `Ya tienes la última versión (${res?.version ?? APP_VERSION})`, btn: 'Buscar', act: 'check' });
  if ((await downloadedVersion()) === res.version) return setUpd({ text: `La versión ${res.version} ya está descargada`, btn: 'Instalar', act: 'install', res });
  setUpd({ text: `Hay una versión nueva: ${res.version}`, btn: 'Descargar', act: 'download', res });
  if (auto) downloadUpdate(res);
}
// Al abrir: una descarga vieja (de esta versión o anterior) ya no sirve.
async function clearOldDownload() {
  const v = await downloadedVersion();
  if (v && compareVersions(v, APP_VERSION) <= 0) { try { await apkPlugin().clear(); } catch { /* nada */ } }
}

async function installUpdate() {
  try {
    const r = await apkPlugin().install();
    waitingPermission = !!r?.needsPermission;
    if (waitingPermission) toast('Activa «Permitir desde esta fuente» y vuelve: la instalación sigue sola');
  } catch (e) { setUpd({ text: e?.message ?? 'No se pudo abrir el instalador', btn: 'Instalar', act: 'install' }); }
}

async function downloadUpdate(res) {
  const U = apkPlugin();
  if (!U) { window.open(res.url, '_blank'); return; } // fuera del teléfono (navegador): descarga normal
  const mb = (n) => (n / 1048576).toFixed(1).replace('.', ',');
  setUpd({ text: `Descargando ${res.version}…`, act: 'busy', pct: 0 });
  let h = null;
  try {
    h = await U.addListener('progress', (e) => {
      setUpd({ text: `Descargando ${res.version}${e.total ? ` · ${mb(e.bytes)} de ${mb(e.total)} MB` : '…'}`, act: 'busy', pct: e.percent >= 0 ? e.percent : upd.pct ?? 0 });
    });
  } catch { /* sin avance */ }
  try {
    await U.download({ url: res.url, version: res.version });
    setUpd({ text: `Versión ${res.version} descargada`, btn: 'Instalar', act: 'install', res });
    await installUpdate();
  } catch (e) {
    setUpd({ text: e?.message ?? 'No se pudo descargar la actualización', btn: 'Reintentar', act: 'download', res });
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
  // Elegir un icono de la biblioteca (dashboard-icons, servidos por jsDelivr): útil para programas.
  let slugs = null;
  const picker = sheet.querySelector('#icon-picker');
  const grid = sheet.querySelector('#icon-grid');
  const iq = sheet.querySelector('#icon-q');
  const drawIcons = () => {
    const want = iq.value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const list = want ? slugs.filter((x) => x.replace(/-/g, '').includes(want)) : slugs.slice(0, 0);
    grid.innerHTML = want ? iconGridHtml(list.slice(0, 60)) : '<p class="empty">Escribe el nombre del programa o la marca.</p>';
  };
  sheet.querySelector('#cover-icons').onclick = async () => {
    picker.hidden = !picker.hidden;
    if (picker.hidden) return;
    if (!slugs) {
      grid.innerHTML = '<p class="empty">Cargando iconos…</p>';
      try { slugs = await (await fetch('data/icon-slugs.json')).json(); } catch { grid.innerHTML = '<p class="empty">No se pudo cargar la lista de iconos.</p>'; return; }
    }
    if (!iq.value.trim()) iq.value = programSearchName(item.title).split(/\s+/)[0] ?? '';
    drawIcons();
    iq.focus();
  };
  iq.addEventListener('input', () => slugs && drawIcons());
  grid.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-icon]');
    if (!b) return;
    b.disabled = true;
    try {
      await setManualCover(item, await imageLoader(`https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/${b.dataset.icon}.png`, { kind: 'program' }));
      close();
      toast('Carátula cambiada');
    } catch { b.disabled = false; toast('No se pudo descargar ese icono. Revisa tu conexión.'); }
  });
  // Pegar el enlace de cualquier imagen.
  const urlRow = sheet.querySelector('#url-row');
  sheet.querySelector('#cover-url-open').onclick = () => { urlRow.hidden = !urlRow.hidden; if (!urlRow.hidden) sheet.querySelector('#cover-url').focus(); };
  sheet.querySelector('#cover-url-use').onclick = async () => {
    const url = sheet.querySelector('#cover-url').value.trim();
    if (!/^https?:\/\//i.test(url)) { toast('Pega un enlace que empiece por http:// o https://'); return; }
    try {
      await setManualCover(item, await imageLoader(url, item));
      close();
      toast('Carátula cambiada');
    } catch { toast('No se pudo usar esa imagen: revisa el enlace.'); }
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
