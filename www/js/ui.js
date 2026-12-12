// Vistas: devuelven HTML (texto). Todo texto de los listados pasa por esc().
import { siteName } from './sites.js';
import { generatedCover } from './cover-art.js';
import { seasonEpisodes } from './details.js';

const COLLECTION_LIST = [
  { key: 'peliculas', name: 'Películas', hue: 40, icon: 'film' },
  { key: 'series', name: 'Series', hue: 190, icon: 'tv' },
  { key: 'animes', name: 'Animes', hue: 18, icon: 'tv' },
  { key: 'marvel', name: 'Marvel', hue: 355, icon: 'film' },
  { key: 'dc', name: 'DC', hue: 215, icon: 'film' },
  { key: 'novelas', name: 'Novelas', hue: 320, icon: 'tv' },
  { key: 'juegos', name: 'Juegos NS', hue: 150, icon: 'gamepad' },
  { key: 'programas', name: 'Programas PC', hue: 265, icon: 'window' },
];
// En el inicio y en Ajustes las colecciones van en orden alfabético.
export const COLLECTIONS = [];
// Colecciones de la app más las que crea la persona (desde el buscador global), en orden alfabético.
export function setCustomCollections(custom = []) {
  COLLECTIONS.splice(0, COLLECTIONS.length, ...[...COLLECTION_LIST, ...custom].sort((x, y) => x.name.localeCompare(y.name, 'es')));
}
setCustomCollections();

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICONS = {
  home: '<path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  gamepad: '<rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7 10.5v4M5 12.5h4M16 11h.01M18 14h.01"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M6.5 6.5h.01M9.5 6.5h.01"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 4.9 4.9L20 12l-8 8a2.1 2.1 0 0 1-3-3l8-8z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  gear: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
};
export const icon = (n) => `<span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] ?? ''}</svg></span>`;

export function fmtBytes(b) {
  const gb = b / 1024 ** 3;
  const n = (v, d) => v.toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (gb >= 1024) return `${n(gb / 1024, 2)} TB`;
  if (gb >= 1) return `${n(gb, gb >= 100 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(b / 1024 ** 2))} MB`;
}
const fmtN = (n) => n.toLocaleString('es');
export const plural = (n, one, many) => `${fmtN(n)} ${n === 1 ? one : many}`;

export function bar({ title, back, settings }) {
  return `<header class="bar">
    ${back ? `<a class="icon-btn" href="${esc(back)}" data-back aria-label="Volver">${icon('back')}</a>` : ''}
    <h1>${esc(title)}</h1>
    ${settings ? `<a class="icon-btn" href="#/ajustes" aria-label="Ajustes">${icon('gear')}</a>` : ''}
  </header>`;
}

export const loadButton = (cls = 'btn') => `<label class="${cls}" for="file">Cargar .lst</label>
  <input id="file" type="file" multiple hidden>`;

export function actionSheet(it) {
  return `<div class="sheet" id="action-sheet" role="dialog" aria-label="Opciones de ${esc(it.title)}"><div>
    <strong>${esc(it.title)}</strong>
    <button class="btn ghost" data-act="move">Mover a otra carpeta</button>
    <button class="btn ghost danger" data-act="delete">Eliminar</button>
    <button class="btn ghost" data-act="">Cancelar</button></div></div>`;
}

export function moveSheet(it, paths) {
  const current = (it.path ?? []).join(' › ');
  return `<div class="sheet" id="action-sheet" role="dialog" aria-label="Mover ${esc(it.title)}"><div>
    <strong>Mover «${esc(it.title)}» a…</strong>
    ${paths.length ? paths.map((p, i) => `<button class="btn ghost${p.join(' › ') === current ? ' on' : ''}" data-path="${i}">${esc(p.join(' › '))}</button>`).join('')
      : '<p class="lede">Esta colección no tiene carpetas.</p>'}
    <button class="btn ghost" data-path="">Cancelar</button></div></div>`;
}

export function confirmSheet(it) {
  return `<div class="sheet" id="action-sheet" role="alertdialog" aria-label="Confirmar eliminación"><div>
    <strong>¿Eliminar «${esc(it.title)}»?</strong>
    <p class="lede">Se quita de Stash; tus archivos no se tocan. Puedes recuperarlo en Ajustes › Catálogo.</p>
    <button class="btn danger" data-ok="1">Eliminar</button>
    <button class="btn ghost" data-ok="">Cancelar</button></div></div>`;
}

export function chooserSheet() {
  return `<div class="sheet" id="chooser" role="dialog" aria-label="¿A qué colección pertenece?"><div>
    <strong>¿A qué colección pertenece este listado?</strong>
    ${COLLECTIONS.map((c) => `<button class="btn ghost" data-pick="${c.key}">${esc(c.name)}</button>`).join('')}
    <button class="btn ghost" data-pick="">Cancelar</button></div></div>`;
}

export function homeView(collections, o = {}) {
  let titles = 0, files = 0, bytes = 0;
  const rows = COLLECTIONS.map((c, i) => {
    const items = collections[c.key]?.items ?? [];
    const b = items.reduce((s, it) => s + it.bytes, 0);
    titles += items.length; files += items.reduce((s, it) => s + it.files, 0); bytes += b;
    const thumb = o.thumbs?.[c.key];
    return `<a class="lrow" data-tile href="#/c/${c.key}" style="--h:${c.hue};--i:${i}">
      <span class="lthumb"${thumb ? ` data-cover="${esc(thumb)}"` : ''}><span class="art"></span>${icon(c.icon)}</span>
      <span class="hname">${esc(c.name)}<small>${items.length ? fmtBytes(b) : 'Sin listado'}</small></span>
      <span class="lcount">${items.length ? fmtN(items.length) : ''}</span></a>`;
  }).join('');
  const news = Object.entries(o.news ?? {}).filter(([k]) => !k.startsWith('_'));
  const ownedNews = o.news?._owned?.length ? `<div class="nrow"><span>Ya lo tienes</span><small>${o.news._owned.slice(0, 6).map(esc).join(', ')}${o.news._owned.length > 6 ? '…' : ''} (estaba en Por descargar)</small></div>` : '';
  const newsHtml = news.length || ownedNews ? `<div class="news"><div class="nhead"><b>Novedades del último listado</b><button class="btn ghost" id="news-ok">Entendido</button></div>${ownedNews}
    ${news.map(([k, n]) => `<div class="nrow"><span>${esc(COLLECTIONS.find((c) => c.key === k)?.name ?? k)}</span><small>${[
      n.added.length ? `${plural(n.added.length, 'título nuevo', 'títulos nuevos')}: ${n.added.slice(0, 4).map((x) => esc(x.title)).join(', ')}${n.added.length > 4 ? '…' : ''}` : '',
      n.grown.length ? `nuevos episodios en ${n.grown.slice(0, 4).map((x) => `${esc(x.title)} (+${x.episodes})`).join(', ')}${n.grown.length > 4 ? '…' : ''}` : '',
    ].filter(Boolean).join(' · ')}</small></div>`).join('')}</div>` : '';
  return `<header class="hometitle"><h1>Stash</h1><p>${fmtN(titles)} títulos · ${fmtBytes(bytes)}</p><a class="icon-btn gearbtn" href="#/ajustes" id="gear" aria-label="Ajustes">${icon('gear')}</a></header>
    <main class="${o.intro ? 'intro' : ''}">
    <div class="search gsearch">${icon('search')}<input id="gq" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="Buscar en tu catálogo" aria-label="Buscar en todas las colecciones" value="${esc(o.query ?? '')}"></div>
    <div id="home-results" hidden></div>
    <div id="home-body">
    ${o.update ? `<div class="news upd"><div class="nhead"><b>Stash ${esc(o.update.version)} disponible</b><a class="btn" href="#/ajustes" id="update-go">Actualizar</a></div></div>` : ''}
    ${newsHtml}
    ${o.episodesHtml ?? ''}
    <div id="home-estrenos">${o.estrenosHtml ?? ''}</div>
    ${o.favsHtml ?? ''}
    <h2 class="sec">Colecciones</h2>
    <nav class="clist">${rows}</nav>
    <a class="pendlink" href="#/estadisticas" id="stats-link">${icon('chart')}<span>Estadísticas<small>Calidad, audio, décadas y lo que has visto</small></span>${icon('chev')}</a>
    <a class="pendlink" href="#/pendientes" id="pending-link">${icon('clock')}<span>Pendientes<small>${o.pendingCount ? `${plural(o.pendingCount, 'título incompleto o en emisión', 'títulos incompletos o en emisión')}` : 'Todo está completo'}</small></span>${icon('chev')}</a>
    <p class="foot">${loadButton('btn ghost')}</p></div></main>`;
}

export function pendingView(groups) {
  const body = groups.length ? groups.map(([name, list]) => `<h2 class="sec">${esc(name)} <span class="count">${list.length}</span></h2>
    ${list.map((it) => {
      const g = generatedCover(it.title, it.kind);
      const what = it.status === 'empty' ? 'sin descargar'
        : it.status === 'airing' ? 'en emisión'
        : `${fmtN(it.emptyFiles)} sin descargar`;
      return `<div class="crow" role="link" tabindex="0" data-href="#/i/${encodeURIComponent(it.id)}" data-prow>
        <div class="poster" data-cover="${esc(it.id)}" style="--h:${g.hue}"><span class="art"></span><span class="init">${esc(g.initials)}</span></div>
        <div class="ctext"><b>${esc(it.title)}</b><small>${esc(subline(it))}</small></div>
        <span class="pill warn">${what}</span></div>`;
    }).join('')}`).join('') : '<p class="empty">Nada pendiente: todo está completo.</p>';
  return `${bar({ title: 'Pendientes', back: '#/' })}<main>${body}</main>`;
}


function subline(it) {
  const bits = [];
  if (it.year) bits.push(it.year);
  if (it.wanted) return [...bits, 'Por descargar'].join(' · ');
  if (it.kind === 'series' && it.seasons.length > 1) bits.push(plural(it.seasons.length, 'temporada', 'temporadas'));
  else if (it.kind === 'series') bits.push(plural(it.seasons.reduce((s, x) => s + x.episodes, 0), 'episodio', 'episodios'));
  if (it.version) bits.push(`v${it.version}`);
  bits.push(fmtBytes(it.bytes));
  return bits.join(' · ');
}

const posterInner = (g) => `<span class="art"></span><span class="init">${esc(g.initials)}</span>${icon(g.icon)}`;

export function posterHtml(it, o = {}) {
  const g = generatedCover(it.title, it.kind);
  const badge = it.status === 'empty' ? '<span class="badge empty">sin descargar</span>'
    : it.status === 'partial' ? '<span class="badge">incompleto</span>'
    : it.status === 'airing' ? '<span class="badge live">en emisión</span>'
    : it.status === 'wanted' ? '<span class="badge want">por descargar</span>' : '';
  const w = o.watch?.[it.id];
  const p = o.progress?.(it, w);
  const seen = w?.seen ? `<span class="seen" title="Visto">${icon('check')}</span>` : '';
  const prog = p && p.done > 0 && p.done < p.total ? `<span class="pbar"><i style="width:${Math.round((p.done / p.total) * 100)}%"></i></span>` : '';
  return `<div class="poster" data-cover="${esc(it.id)}" style="--h:${g.hue}">${posterInner(g)}${badge}${seen}${prog}</div>`;
}

export function cardHtml(it, o = {}) {
  // No es un enlace <a>: así Android no muestra su vista previa de enlace al mantenerlo pulsado.
  return `<div class="card" role="link" tabindex="0" data-href="#/i/${encodeURIComponent(it.id)}" data-card>
    ${posterHtml(it, o)}<h3>${esc(it.title)}</h3><div class="sub">${esc(o.withCollection ? `${COLLECTIONS.find((c) => c.key === it.collection)?.name ?? ''} · ${subline(it)}` : subline(it))}</div></div>`;
}

export function gridHtml(items, o = {}) {
  if (!items.length) return `<p class="empty">${o.emptyText ?? 'No hay resultados. Prueba con otra palabra o quita filtros.'}</p>`;
  if (o.flat) return `<div class="grid">${items.map((i) => cardHtml(i, o)).join('')}</div>`;
  const groups = new Map();
  for (const it of items) {
    const g = it.group ?? '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }
  return [...groups].map(([g, list]) =>
    `${g ? `<h2 class="group-title">${esc(g)}<span class="count">${list.length}</span></h2>` : ''}
     <div class="grid">${list.map((i) => cardHtml(i, o)).join('')}</div>`).join('');
}

export function shelfHtml(title, items, o = {}) {
  if (!items.length) return '';
  return `<h2 class="sec">${esc(title)}</h2><div class="shelf">${items.map((i) => cardHtml(i, o)).join('')}</div>`;
}

const ESTADOS = [['', 'Todo'], ['completas', 'Completas'], ['incompletas', 'Incompletas'], ['emision', 'En emisión'], ['porver', 'Por ver'], ['vistas', 'Vistas']];
const ORDENES = [['', 'Orden del listado'], ['nombre', 'Nombre'], ['anio', 'Año, recientes primero'], ['tamano', 'Tamaño, mayores primero']];

export function filtersHtml(st = {}) {
  return `<div class="filters">
    <select id="sort" class="select" aria-label="Ordenar">${ORDENES.map(([v, l]) => `<option value="${v}"${(st.sort ?? '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
    ${ESTADOS.map(([v, l]) => `<button class="chip${(st.estado ?? '') === v ? ' on' : ''}" data-estado="${v}">${l}</button>`).join('')}
    <button class="chip${st.hd ? ' on' : ''}" data-toggle="hd">1080p</button>
    <button class="chip${st.latino ? ' on' : ''}" data-toggle="latino">Latino</button>
  </div>`;
}

export function foldersView(def, folders, o) {
  const rows = folders.map((f) => {
    const years = f.items.map((i) => i.year).filter(Boolean);
    const span = years.length ? (Math.min(...years) === Math.max(...years) ? `${Math.min(...years)}` : `${Math.min(...years)}-${Math.max(...years)}`) : '';
    const first = f.items.find((i) => i.kind !== 'tool') ?? f.items[0];
    const g = generatedCover(first.title, first.kind);
    return `<a class="frow" href="${o.hrefOf([...o.prefix, f.name])}" data-folder>
      <div class="poster fthumb" data-cover="${esc(first.id)}" style="--h:${g.hue}"><span class="art"></span><span class="init">${esc(generatedCover(f.name.replace(/^(Marvel'?s|DC)\s+/i, ''), 'movie').initials)}</span></div>
      <span class="hname">${esc(f.name)}<small>${[plural(f.items.length, 'título', 'títulos'), span, fmtBytes(f.bytes)].filter(Boolean).join(' · ')}</small></span>
      ${icon('chev')}</a>`;
  }).join('');
  return `${bar({ title: o.title, back: o.back })}<main>
    <div class="search"><input id="q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off"
      placeholder="Buscar en ${esc(o.title)}" aria-label="Buscar en ${esc(o.title)}"></div>
    <div id="results" hidden></div>
    <div id="folders">
      <nav class="group">${rows}</nav>
      ${o.loose.length ? `<h2 class="sec">Títulos</h2>${gridHtml(o.loose, { flat: true })}` : ''}
      ${o.top ? `<nav class="group gap"><a class="frow" href="#/c/${def.key}/todo" data-folder-all>
        <span class="hico" style="--h:${def.hue}">${icon(def.icon)}</span>
        <span class="hname">Ver todo<small>${plural(o.total, 'título', 'títulos')} de todas las carpetas</small></span>${icon('chev')}</a></nav>` : ''}
    </div></main>`;
}

export function collectionView(def, st = {}, back = '#/') {
  return `${bar({ title: def.name, back })}<main>
    <div class="search"><input id="q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off"
      placeholder="Buscar en ${esc(def.name)}" value="${esc(st.q ?? '')}" aria-label="Buscar en ${esc(def.name)}"></div>
    ${filtersHtml(st)}
    <div id="results"></div></main>`;
}

export function seasonTitle(s) {
  const years = /\[(\d{4}(?:\s*-\s*\d{4})?)\]/.exec(s.label)?.[1]?.replace(/\s/g, '');
  if (s.number == null) return s.label.replace(/_\s/g, ': ').replace(/\s*\[(HD|IMAX HD)\]/g, '');
  return `Temporada ${s.number}${years ? ` · ${years}` : ''}`;
}

export const mediaText = (m) => [
  m?.qualities?.join(' / '), m?.sources?.join(' / '), m?.codecs?.join(' / '), m?.hdr?.join(' / '), m?.extras?.join(' · '),
  m?.audio?.length ? `Audio ${m.audio.join(' e ')}` : '', m?.subs ? 'Subtítulos' : '',
].filter(Boolean).join(' · ');
export const seasonCoverId = (it, s) => `${it.id}#s${s.number ?? 0}`;

function seasonHtml(s, it, idx = 0, w = null, det = null) {
  const epi = seasonEpisodes(it, s, det);
  const done = !!(w?.seen || w?.seasons?.includes(idx));
  const g = generatedCover(it.title, it.kind);
  const showThumb = it.kind === 'series' && it.seasons.length > 1 && s.number != null;
  const thumb = showThumb
    ? `<div class="poster sthumb" data-cover="${esc(seasonCoverId(it, s))}" data-fallback="${esc(it.id)}" style="--h:${g.hue}"><span class="art"></span><span class="init">${esc(String(s.number))}</span></div>` : '';
  const media = mediaText(s.media);
  return `<section class="season${showThumb ? ' withthumb' : ''}" data-season>${thumb}<div class="sbody">
    <div class="shead"><h3>${esc(seasonTitle(s))}</h3>
      ${it.seasons.length > 1 ? `<button class="tick${done ? ' on' : ''}" data-sseen="${idx}" aria-pressed="${done}" aria-label="Marcar ${esc(seasonTitle(s))} como vista">${icon('check')}</button>` : ''}</div>
    <div class="meta"><span>${epi ? `${fmtN(epi.have)} de ${fmtN(epi.total)} episodios` : plural(s.episodes, 'episodio', 'episodios')}</span><span>${fmtBytes(s.bytes)}</span>
      ${s.airing ? '<span class="pill warn">en emisión</span>' : s.emptyFiles ? `<span class="pill warn">${fmtN(s.emptyFiles)} sin descargar</span>`
        : epi?.missing?.length ? `<span class="pill warn">faltan ${esc(epi.missing.join(', '))}</span>`
        : epi && !epi.missing && epi.have < epi.total ? '<span class="pill warn">incompleta</span>'
        : s.episodes ? '<span class="pill">completa</span>' : ''}</div>
    ${media ? `<div class="meta"><span>${esc(media)}</span></div>` : ''}
    ${s.ranges.length ? `<div class="ranges" aria-label="Episodios">${s.ranges.map((r) => `<span class="range">${esc(r)}</span>`).join('')}</div>` : ''}
  </div></section>`;
}

function infoHtml(d) {
  if (d === undefined) return '';
  if (!d) return '<p class="src">Los datos de este título se descargan solos cuando hay conexión. <button class="link" id="det-refresh">Buscar ahora</button></p>';
  if (d.empty) return '<p class="src">No se encontraron datos de este título. <button class="link" id="det-refresh">Volver a buscar</button></p>';
  const long = (d.synopsis ?? '').length > 260;
  const val = (v) => (/^https?:\/\//.test(v) ? `<a href="${esc(v)}" data-ext>${esc(v.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : esc(v));
  const rows = [...d.facts, ...(d.score ? [['Puntuación', `${d.score.toFixed(1).replace('.', ',')} de 10`]] : [])];
  return `<section class="info">
    ${d.synopsis ? `<p class="syn${long ? ' clamp' : ''}" id="syn" lang="${d.synopsisLang}">${esc(d.synopsis)}</p>${long ? '<button class="link" id="syn-more">Leer más</button>' : ''}` : ''}
    ${d.genres.length ? `<div class="genres">${d.genres.map((g) => `<span class="pill">${esc(g)}</span>`).join('')}</div>` : ''}
    ${rows.length ? `<dl class="dl">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${val(v)}</dd></div>`).join('')}</dl>` : ''}
    <p class="src">Datos de ${esc(d.sources.join(', '))}${d.synopsisLang === 'en' ? ' · sinopsis en inglés' : ''} · <button class="link" id="det-refresh">Actualizar</button></p>
  </section>`;
}

export function itemView(it, backHref, o = {}) {
  const w = o.watch;
  const p = o.progress ?? { done: 0, total: 1 };
  const g = generatedCover(it.title, it.kind);
  const facts = [it.years ?? it.year, it.group, mediaText(it.media), it.version && `v${it.version}`, plural(it.files, 'archivo', 'archivos'), fmtBytes(it.bytes)]
    .filter(Boolean).map((f) => `<span>${esc(f)}</span>`).join('');
  const status = it.status === 'empty' ? '<span class="pill warn">sin descargar</span>'
    : it.status === 'partial' ? `<span class="pill warn">${fmtN(it.emptyFiles)} sin descargar</span>`
    : it.status === 'airing' ? '<span class="pill warn">en emisión: aún faltan episodios</span>' : '';
  const det = it.details
    ? `<div class="kv"><div><b>${it.details.base}</b><span>base</span></div><div><b>${it.details.updates}</b><span>actualizaciones</span></div><div><b>${it.details.dlc}</b><span>DLC</span></div></div>
       ${it.details.latestVersion ? `<p class="lede">Última versión: v${esc(it.details.latestVersion)}</p>` : ''}` : '';
  return `${bar({ title: it.title, back: backHref })}<main>
    <div class="hero"><div class="poster" data-cover="${esc(it.id)}" style="--h:${g.hue}">${posterInner(g)}</div>
      <div><h2>${esc(it.title)}</h2><div class="facts">${facts}</div><p>${status}</p></div></div>
    ${it.wanted ? `<div class="actions">
      <button class="btn ghost danger" id="unwant">Quitar de Por descargar</button>
      <button class="btn ghost" id="cover-change">Cambiar carátula</button>
    </div>
    <div id="release">${o.releaseHtml ?? ''}</div><div id="sitesbox"></div>` : `<div class="actions">
      <button class="btn${w?.seen ? '' : ' ghost'}" id="seen" aria-pressed="${!!w?.seen}">${icon('check')}${w?.seen ? 'Visto' : 'Marcar como visto'}</button>
      <button class="btn ghost${o.fav ? ' fav' : ''}" id="fav" aria-pressed="${!!o.fav}" aria-label="Favorito">${icon('star')}${o.fav ? 'Favorito' : 'Añadir a favoritos'}</button>
      <button class="btn ghost" id="cover-change">Cambiar carátula</button>
    </div>`}
    ${o.episodesHtml ?? ''}
    ${p.total > 1 ? `<div class="prog"><span>${p.done} de ${p.total} temporadas vistas</span><span class="updbar"><i style="width:${Math.round((p.done / p.total) * 100)}%"></i></span></div>` : ''}
    ${infoHtml(o.details)}
    ${det}${it.seasons.map((x, i) => seasonHtml(x, it, i, w, o.details)).join('')}</main>`;
}

export function coverSheet({ canSearch, candidates, message }) {
  const list = candidates
    ? (candidates.length
      ? `<div class="cands">${candidates.map((c, i) => `<button class="cand" data-cand="${i}">
          <span class="poster"><img src="${esc(c.url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></span>
          <b>${esc(c.title)}</b><small>${c.year ? `${c.year} · ` : 'Año desconocido · '}${esc(SOURCE_LABELS[c.source] ?? c.source)}</small></button>`).join('')}</div>`
      : '<p class="empty">No hay otras coincidencias.</p>')
    : '';
  return `<div class="sheet" id="cover-sheet" role="dialog" aria-label="Cambiar carátula"><div>
    <strong>Cambiar carátula</strong>
    ${message ? `<p class="lede">${esc(message)}</p>` : ''}
    ${canSearch ? '<button class="btn ghost" id="cover-search">Buscar otra</button>' : ''}
    ${list}
    <label class="btn ghost" for="cover-file">Elegir de la galería</label>
    <input id="cover-file" type="file" accept="image/*" hidden>
    <button class="btn ghost" id="cover-icons">Elegir un icono</button>
    <div id="icon-picker" hidden>
      <input id="icon-q" class="field" type="search" placeholder="Buscar icono (ej. firefox, telegram)" aria-label="Buscar icono" autocomplete="off">
      <div id="icon-grid" class="icons"></div>
    </div>
    <button class="btn ghost" id="cover-url-open">Pegar enlace de imagen</button>
    <div id="url-row" class="urlrow" hidden>
      <input id="cover-url" class="field" type="url" inputmode="url" placeholder="https://…/imagen.jpg" aria-label="Enlace de la imagen">
      <button class="btn" id="cover-url-use">Usar</button>
    </div>
    <button class="btn ghost" id="cover-close">Cerrar</button></div></div>`;
}

const ICON_CDN = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/';
export function iconGridHtml(slugs) {
  if (!slugs.length) return '<p class="empty">Ningún icono con ese nombre.</p>';
  return slugs.map((s) => `<button class="icon-pick" data-icon="${esc(s)}" aria-label="${esc(s)}"><img src="${ICON_CDN}${esc(s)}.png" alt="" loading="lazy" onerror="this.parentNode.remove()"><small>${esc(s.replace(/-/g, ' '))}</small></button>`).join('');
}

export const SOURCE_LABELS = {
  anilist: 'AniList', kitsu: 'Kitsu', tvmaze: 'TVMaze',
  wikipedia: 'Wikipedia', 'wikipedia-es': 'Wikipedia (es)', shikimori: 'Shikimori', imdb: 'IMDb', 'imdb-num': 'IMDb (saga)', 'imdb-year': 'IMDb (por año)', wikidata: 'Wikidata (logos)', puente: 'Wikidata → IMDb', 'puente-es': 'Wikipedia (es) → IMDb', switch: 'Nintendo (iconos)', eshop: 'eShop Nintendo', iconos: 'Iconos (jsDelivr)', ecured: 'EcuRed',
};

export function sourcesResultHtml(list) {
  return list.map((r) => `<span class="srcline ${r.ok ? 'ok' : 'bad'}">${r.ok ? '✓' : '✗'} ${esc(SOURCE_LABELS[r.source] ?? r.source)}
    <small>${r.ok ? `${r.ms} ms` : esc(r.error ?? 'sin respuesta')}</small></span>`).join('');
}

function healthHtml(health = {}) {
  const lines = Object.entries(health).map(([n, h]) =>
    `<span class="srcline">${esc(SOURCE_LABELS[n] ?? n)} <small>${h.ok} con carátula · ${h.empty} sin coincidencia · ${h.error} fallos</small></span>`);
  return lines.join('');
}

function loadedSummary(collections) {
  const metas = COLLECTIONS.map((c) => collections[c.key]?.meta).filter(Boolean);
  if (!metas.length) return 'Ninguno todavía';
  const last = Math.max(...metas.map((m) => m.loadedAt));
  return `${metas.length} de ${COLLECTIONS.length} colecciones · último el ${new Date(last).toLocaleDateString('es', { day: 'numeric', month: 'short' })}`;
}
// Ajustes → Listados cargados: qué archivo tiene cada colección y cuándo se cargó.
export function listsView(collections) {
  const rows = COLLECTIONS.map((c) => {
    const m = collections[c.key]?.meta;
    const when = m ? new Date(m.loadedAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    return `<div class="row"><div>${esc(c.name)}<small>${m ? `${esc(m.fileName)} · ${esc(when)}` : 'Sin listado'}</small></div></div>`;
  }).join('');
  return `${bar({ title: 'Listados cargados', back: '#/ajustes' })}<main>
    <div class="group">${rows}</div>
    <p class="foot">${loadButton('btn ghost')}</p></main>`;
}

// Ajustes → Sitios de descarga: la lista, agregar, quitar y probar desde la conexión del teléfono.
export function sitesView(sites, results = {}) {
  const rows = sites.map((u, i) => {
    const r = results[u];
    const status = !r ? esc(u) : r.testing ? 'Probando…' : r.ok
      ? `Se puede leer${r.via === 'wp' ? ' (por su buscador de WordPress)' : ` · ${r.links} enlaces`}${r.found?.length ? ` · ya tiene: ${esc(r.found.join(', '))}` : ''}`
      : `No se puede: ${esc(r.why)}`;
    return `<div class="row"><div>${esc(siteName(u))}<small class="${r && !r.testing ? (r.ok ? 'ok' : 'bad') : ''}">${status}</small></div>
      <button class="btn ghost" data-site-del="${i}" aria-label="Quitar ${esc(siteName(u))}">Quitar</button></div>`;
  }).join('');
  return `${bar({ title: 'Sitios de descarga', back: '#/ajustes' })}<main>
    <p class="foot">Cada hora, con la app cerrada, Stash mira la portada de estos sitios y busca en ellos lo que tienes en Por descargar. Si un sitio lo sube, te llega un aviso; al tocarlo se abre la página.</p>
    <div class="group">${rows || '<div class="row"><div>Sin sitios<small>Agrega uno abajo</small></div></div>'}</div>
    <form class="group" id="site-add"><div class="row col"><label for="site-url">Agregar sitio<small>La dirección del sitio. Si su buscador no es el normal, pon la dirección de una búsqueda con {q} donde va el título.</small></label>
      <div class="addrow"><input id="site-url" type="text" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://sitio.com/" autocomplete="off"><button class="btn" type="submit">Agregar</button></div></div></form>
    <p class="foot"><button class="btn ghost" id="sites-test">Probar sitios</button> <button class="btn ghost" id="sites-now">Revisar ahora</button></p></main>`;
}

// Ajustes (opción B): una sola página, la actualización primero y después cuatro grupos; lo largo va en su propia pantalla.
const THEME_NAMES = { auto: 'Automático', light: 'Claro', dark: 'Oscuro' };
const chevRow = (href, id, label, sub) => `<a class="row rowlink" href="${href}" id="${id}"><div>${label}<small>${sub}</small></div>${icon('chev')}</a>`;
// Ajustes → Ocultos de Inicio: cada estreno marcado «No me interesa», para volver a mostrarlo.
export function hiddenView(list, fmt) {
  const rows = list.map((x) => {
    const g = generatedCover(x.title, x.kind ?? 'movie');
    return `<div class="crow est"><div class="poster" style="--h:${g.hue}">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="init">${esc(g.initials)}</span></div>
      <div class="ctext"><b>${esc(x.title)}</b><small>${x.date ? esc(fmt(x.date)) : 'Estreno'}</small></div>
      <button class="btn ghost" data-unhide="${esc(x.key)}">Mostrar</button></div>`;
  }).join('');
  return `${bar({ title: 'Ocultos de Inicio', back: '#/ajustes' })}<main>
    <p class="foot">No salen en Próximos estrenos de Inicio; en Estrenos sí.</p>
    ${rows || '<p class="empty">No hay estrenos ocultos.</p>'}
    ${list.length > 1 ? '<p class="foot"><button class="btn ghost" id="unhide-all">Mostrar todos</button></p>' : ''}</main>`;
}
// Ajustes → Títulos eliminados: los quitados de la app, para restaurarlos uno a uno o todos.
export function removedView(list) {
  const body = !list ? '<p class="empty">Cargando…</p>' : list.map(({ id, item, col }) => {
    const title = item?.title ?? id.split(':')[1] ?? id;
    const g = generatedCover(title, item?.kind ?? 'movie');
    return `<div class="crow est"><div class="poster" data-cover="${esc(id)}" style="--h:${g.hue}"><span class="art"></span><span class="init">${esc(g.initials)}</span></div>
      <div class="ctext"><b>${esc(title)}</b><small>${esc([col, item?.year].filter(Boolean).join(' · ') || 'Ya no está en el listado')}</small></div>
      <button class="btn ghost" data-restore="${esc(id)}">Restaurar</button></div>`;
  }).join('') || '<p class="empty">No hay títulos eliminados.</p>';
  return `${bar({ title: 'Títulos eliminados', back: '#/ajustes' })}<main>${body}
    ${list && list.length > 1 ? '<p class="foot"><button class="btn ghost" id="restore-all">Restaurar todos</button></p>' : ''}</main>`;
}

// Plataformas que se pueden añadir (las que no tienes), filtradas por lo que escribes.
export function platformAddHtml(all, mine, query = '') {
  const plain = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const q = plain(query);
  const list = all.filter((p) => !mine.includes(p.key) && (!q || [p.name, ...p.names].some((n) => plain(n).includes(q))));
  return list.map((p) => `<div class="row"><div>${esc(p.name)}</div><button class="btn ghost" data-plat-add="${p.key}" aria-label="Añadir ${esc(p.name)}">Añadir</button></div>`).join('')
    || `<div class="row"><div>${q ? 'No hay ninguna con ese nombre' : 'Ya tienes todas'}<small>${q ? 'Prueba con otro nombre' : ''}</small></div></div>`;
}
export function settingsView(o, page = '') {
  const { theme, collections, progress, coverCounts, version, health, removedCount = 0 } = o;
  const covers = coverCounts
    ? `${fmtN(coverCounts.con)} de ${fmtN(coverCounts.total)} con carátula${progress && progress.done < progress.total ? ' · buscando…' : ''}`
    : 'Calculando…';
  const platNames = (o.platformsAll ?? []).filter((p) => (o.platforms ?? []).includes(p.key)).map((p) => p.name);
  if (page === 'apariencia') {
    return `${bar({ title: 'Apariencia', back: '#/ajustes' })}<main><div class="group">
      <div class="row col"><div>Tema<small>Automático sigue el modo del teléfono</small></div>
        <div class="seg" role="radiogroup" aria-label="Tema">${Object.entries(THEME_NAMES).map(([v, l]) =>
          `<button role="radio" aria-checked="${theme === v}" class="${theme === v ? 'on' : ''}" data-theme-opt="${v}">${l}</button>`).join('')}</div></div>
      <div class="row"><div>Liquid Glass<small>Barras y bloques de cristal, fondo negro o blanco. Gasta algo más de batería</small></div>
        <button class="switch${o.glass ? ' on' : ''}" role="switch" aria-checked="${!!o.glass}" id="glass-toggle" aria-label="Liquid Glass"></button></div>
    </div></main>`;
  }
  if (page === 'plataformas') {
    const all = o.platformsAll ?? [];
    const mine = (o.platforms ?? []).map((k) => all.find((p) => p.key === k)).filter(Boolean);
    return `${bar({ title: 'Plataformas', back: '#/ajustes' })}<main>
      <p class="foot">Sus estrenos salen en Inicio y en Estrenos.</p>
      <h2 class="sec">Tus plataformas <span class="count">${mine.length}</span></h2>
      <div class="group" id="plat-mine">${mine.map((p) => `<div class="row"><div>${esc(p.name)}</div><button class="btn ghost" data-plat-del="${p.key}" aria-label="Quitar ${esc(p.name)}">Quitar</button></div>`).join('')
        || '<div class="row"><div>Ninguna todavía<small>Busca abajo y añade las que uses</small></div></div>'}</div>
      <h2 class="sec">Añadir</h2>
      <div class="search gsearch platsearch">${icon('search')}<input id="plat-q" type="search" autocomplete="off" placeholder="Buscar plataforma" aria-label="Buscar plataforma" value="${esc(o.platQuery ?? '')}"></div>
      <div class="group" id="plat-add"></div></main>`;
  }
  if (page === 'datos') {
    return `${bar({ title: 'Carátulas y fichas', back: '#/ajustes' })}<main><div class="group">
      <div class="row"><div>Carátulas<small id="cover-progress">${covers}</small></div>
        <a class="btn ghost" href="#/ajustes/caratulas" id="covers-link">Ver cuáles</a></div>
      <div class="row"><div>Fichas<small id="det-progress">Calculando…</small></div></div>
      <div class="row col"><div>Fuentes<small>Comprueba qué servicios responden desde tu conexión.</small>
        <div id="sources-result" class="srcs">${healthHtml(health)}</div></div>
        <button class="btn ghost" id="sources-test">Probar conexión</button></div>
    </div></main>`;
  }
  if (page === 'copia') {
    return `${bar({ title: 'Copia de seguridad', back: '#/ajustes' })}<main><div class="group">
      <div class="row"><div>Guardar copia<small>Vistos, favoritos, tema y carátulas que elegiste tú</small></div>
        <button class="btn ghost" id="backup-export">Exportar</button></div>
      <div class="row"><div>Restaurar copia<small>Abre un archivo de copia de Stash (o de Lister)</small></div>
        <label class="btn ghost" for="backup-file">Importar</label><input id="backup-file" type="file" hidden></div>
    </div></main>`;
  }
  return `${bar({ title: 'Ajustes', back: '#/' })}<main>
    <h2 class="sec">Aplicación</h2>
    <div class="group">
      <div class="row"><div>Versión ${version ? esc(version) : ''}<small id="update-result">Busca si hay una versión nueva</small></div>
        <button class="btn ghost" id="update-check">Buscar</button></div>
    </div>
    <h2 class="sec">Tus listados</h2>
    <div class="group">
      <div class="row"><div>Cargar listado<small>Abre un .lst nuevo para actualizar una colección</small></div>${loadButton()}</div>
      ${chevRow('#/ajustes/listados', 'lists-link', 'Listados cargados', loadedSummary(collections))}
      ${o.hiddenCount ? chevRow('#/ajustes/ocultos', 'hidden-link', 'Ocultos de Inicio', `${plural(o.hiddenCount, 'estreno marcado', 'estrenos marcados')} «No me interesa»`) : ''}
      ${removedCount ? chevRow('#/ajustes/eliminados', 'removed-link', 'Títulos eliminados', `${plural(removedCount, 'título quitado', 'títulos quitados')} de la app`) : ''}
    </div>
    <h2 class="sec">Estrenos y avisos</h2>
    <div class="group">
      ${chevRow('#/ajustes/plataformas', 'plats-link', 'Plataformas', esc(platNames.join(', ') || 'Ninguna elegida'))}
      ${chevRow('#/ajustes/sitios', 'sites-link', 'Sitios de descarga', `${plural((o.sites ?? []).length, 'sitio', 'sitios')} · revisa cada hora tu lista Por descargar`)}
    </div>
    <h2 class="sec">Carátulas</h2>
    <div class="group">
      ${chevRow('#/ajustes/datos', 'data-link', 'Estado y fuentes', `<span id="cover-progress">${covers}</span>`)}
    </div>
    <h2 class="sec">Más</h2>
    <div class="group">
      ${chevRow('#/ajustes/apariencia', 'look-link', 'Apariencia', `${THEME_NAMES[theme] ?? 'Automático'}${o.glass ? ' · Liquid Glass' : ''}`)}
      ${chevRow('#/ajustes/copia', 'backup-link', 'Copia de seguridad', 'Guardar o restaurar vistos, favoritos y carátulas')}
    </div>
    </main>`;
}

export function updateResultHtml(res) {
  if (res.error === 'sin-conexion') return 'Sin conexión. Inténtalo con internet.';
  if (res.error) return 'No se pudo leer la última versión. Inténtalo más tarde.';
  if (!res.available) return `Ya tienes la última versión (${esc(res.version)}).`;
  if (res.ready) return `La versión ${esc(res.version)} ya está descargada<br><button class="btn" id="update-install" style="margin-top:8px">Instalar</button>`;
  return `Hay una versión nueva: ${esc(res.version)}<br><button class="btn" id="update-install" style="margin-top:8px">Descargar e instalar</button>`;
}

export const COVER_LABELS = {
  descargada: 'con carátula', manual: 'elegida por ti', sin: 'no encontrada', pendiente: 'pendiente', generada: 'generada',
};

export function coversView({ rows, filter }) {
  const isCon = (r) => r.state === 'descargada' || r.state === 'manual';
  const con = rows.filter(isCon).length;
  const tabs = [['', 'Todos', rows.length], ['con', 'Con carátula', con], ['sin', 'Sin carátula', rows.length - con]];
  const shown = rows.filter((r) => (filter === 'con' ? isCon(r) : filter === 'sin' ? !isCon(r) : true));
  const list = shown.length
    ? shown.map((r) => {
      const g = generatedCover(r.item.title, r.item.kind);
      return `<div class="crow" role="link" tabindex="0" data-href="#/i/${encodeURIComponent(r.item.id)}" data-crow>
        <div class="poster" data-cover="${esc(r.item.id)}" style="--h:${g.hue}"><span class="art"></span><span class="init">${esc(g.initials)}</span></div>
        <div class="ctext"><b>${esc(r.item.title)}</b><small>${esc(r.collectionName)}</small></div>
        <span class="pill${isCon(r) ? '' : ' warn'}">${COVER_LABELS[r.state]}</span></div>`;
    }).join('')
    : '<p class="empty">Nada en esta lista.</p>';
  return `${bar({ title: 'Carátulas', back: '#/ajustes' })}<main>
    <nav class="tabs" aria-label="Filtrar">${tabs.map(([f, label, n]) =>
      `<a class="tab${filter === f ? ' on' : ''}" href="#/ajustes/caratulas${f ? `/${f}` : ''}" data-tab="${f}">${label} <span class="count">${fmtN(n)}</span></a>`).join('')}</nav>
    ${list}</main>`;
}

const TYPE_LABELS = { movie: 'Película', series: 'Serie', anime: 'Anime', game: 'Juego' };

export function searchView(st = {}) {
  const types = [['all', 'Todo'], ['movie', 'Películas'], ['series', 'Series'], ['anime', 'Animes'], ['game', 'Juegos']];
  return `${bar({ title: 'Buscar en internet', back: '#/', settings: true })}<main>
    <form class="search" id="oform" role="search"><input id="oq" type="search" inputmode="search" enterkeyhint="search" autocomplete="off"
      placeholder="Película, serie, anime o juego" aria-label="Buscar en internet" value="${esc(st.q ?? '')}"></form>
    <div class="filters">${types.map(([v, l]) => `<button class="chip${(st.type ?? 'all') === v ? ' on' : ''}" data-otype="${v}">${l}</button>`).join('')}</div>
    <div id="oresults">${st.q ? '' : '<p class="empty">Busca cualquier título, aunque no lo tengas, para añadirlo a «Por descargar».</p>'}</div></main>`;
}

export function onlineResultsHtml(results, state = {}, followed = new Set()) {
  if (!results.length) return '<p class="empty">Nada encontrado. Prueba con el nombre en inglés o en español.</p>';
  return `<div class="grid">${results.map((r, i) => {
    const s = state[r.key];
    return `<div class="card ores" data-res="${i}" role="button" tabindex="0">
      <span class="poster${r.type === 'game' ? ' sq' : ''}" style="--h:220">${r.poster ? `<img src="${esc(r.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
        ${s === 'owned' ? '<span class="badge">ya lo tienes</span>' : s === 'wanted' ? '<span class="badge want">por descargar</span>' : ''}
        ${s === 'owned' ? '' : heartBtn(r.key, followed.has(r.key), 'data-fav')}</span>
      <h3>${esc(r.title)}</h3><div class="sub">${[r.year, TYPE_LABELS[r.type]].filter(Boolean).join(' · ')}</div></div>`;
  }).join('')}</div>`;
}

// Estadísticas: barras simples, cada bloque con su número.
export function statsView(st) {
  const bars = (rows, fmtV = fmtN) => {
    const max = Math.max(1, ...rows.map(([, v]) => v));
    return rows.map(([l, v]) => `<div class="srow"><span>${esc(l)}</span><div class="sbar"><i style="width:${Math.round((v / max) * 100)}%"></i></div><b>${fmtV(v)}</b></div>`).join('');
  };
  const pct = st.seen.of ? Math.round((st.seen.titles / st.seen.of) * 100) : 0;
  return `${bar({ title: 'Estadísticas', back: '#/' })}<main class="statsv">
    <div class="stotal"><div><b>${fmtN(st.total.titles)}</b><small>títulos</small></div><div><b>${fmtBytes(st.total.bytes)}</b><small>en total</small></div><div><b>${pct}%</b><small>visto</small></div></div>
    <h2 class="sec">Por colección</h2><div class="group sgroup">${bars(st.byCollection.map((c) => [c.name, c.count]))}</div>
    <h2 class="sec">Espacio por colección</h2><div class="group sgroup">${bars(st.byCollection.map((c) => [c.name, c.bytes]).sort((a, b) => b[1] - a[1]), fmtBytes)}</div>
    <h2 class="sec">Calidad de películas y series</h2><div class="group sgroup">${bars(st.quality)}</div>
    <h2 class="sec">Audios</h2><div class="group sgroup">${bars(st.audios)}</div>
    <h2 class="sec">Por década</h2><div class="group sgroup">${bars(st.decades)}</div>
    <h2 class="sec">Lo visto</h2><div class="group sgroup">${bars([['Vistos', st.seen.titles], ['A medias', st.seen.inProgress], ['Sin ver', Math.max(0, st.seen.of - st.seen.titles - st.seen.inProgress)]])}</div>
    <h2 class="sec">Lo que más ocupa</h2><div class="group">${st.biggest.map((i) => `<a class="row" href="#/i/${encodeURIComponent(i.id)}"><div>${esc(i.title)}<small>${esc(COLLECTIONS.find((c) => c.key === i.collection)?.name ?? '')}</small></div><b class="sval">${fmtBytes(i.bytes)}</b></a>`).join('')}</div>
  </main>`;
}

// Siguiendo: lo que marcaste con ♡, con su fecha si ya se sabe.
export function followingView(list, fmt, continueHtml = '') {
  const rows = list.map((f) => {
    const g = generatedCover(f.title, f.kind);
    const meta = [f.date ? fmt(f.date) : 'Sin fecha todavía', f.kind === 'series' ? 'Serie' : f.kind === 'game' ? 'Juego' : 'Película'].join(' · ');
    return `<div class="crow est tap" data-fkey="${esc(f.key)}" role="button" tabindex="0">
      <div class="poster${f.kind === 'game' ? ' sq' : ''}" style="--h:${g.hue}">${f.poster ? `<img src="${esc(f.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="init">${esc(g.initials)}</span></div>
      <div class="ctext"><b>${esc(f.title)}</b><small>${esc(meta)}</small></div>
      ${heartBtn(f.key, true)}</div>`;
  }).join('');
  return `${bar({ title: 'Siguiendo', back: '#/', settings: true })}<main>
    ${continueHtml}${continueHtml ? '<h2 class="sec">Próximos</h2>' : ''}
    <p class="lede">Te aviso cuando se confirme la fecha de estreno de una película (en cines o en digital) y cuando salga la temporada nueva de una serie.</p>
    ${rows || '<p class="empty">Todavía no sigues nada. Toca ♡ en un estreno o en el buscador.</p>'}</main>`;
}

// Inicio: fila de estrenos del mes con la fecha encima de cada carátula.
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
export function estrenosRowHtml(list, label, href = '#/estrenos') {
  if (!list.length) return '';
  return `<h2 class="sec seclink"><a href="${href}">${esc(label)} ${icon('chev')}</a></h2><div class="shelf">${list.map((x) => {
    const g = generatedCover(x.title, x.kind);
    const [, m, d] = String(x.date ?? '').split('-').map(Number);
    const badge = x.date ? `<span class="dbadge"><b>${d}</b>${MES3[m - 1]}</span>` : '<span class="dbadge">pronto</span>';
    return `<a class="card" href="${href}"${x.key ? ` data-ekey="${esc(x.key)}"` : ''}><span class="poster${x.kind === 'game' ? ' sq' : ''}" style="--h:${g.hue}">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="init">${esc(g.initials)}</span>
      ${badge}${x.where ? `<span class="where">${esc(x.where)}</span>` : ''}</span><h3>${esc(x.title)}</h3></a>`;
  }).join('')}</div>`;
}

// Barra de abajo: las cinco secciones principales.
// Ajustes ya no va en la barra: es el engranaje de arriba a la derecha en estas cinco pantallas.
export const TABS = [['#/', 'Inicio', 'home'], ['#/estrenos', 'Estrenos', 'star'], ['#/siguiendo', 'Siguiendo', 'heart'], ['#/por-descargar', 'Por descargar', 'clock'], ['#/buscar', 'Buscar', 'search']];
export function tabbarHtml(active, wantedCount = 0) {
  return `<div class="dockpill"><span class="pill-ind" id="pill-ind"></span>${TABS.map(([href, label, ic]) => `<a href="${href}" class="tbi${href === active ? ' on' : ''}" id="tab-${ic}"${href === active ? ' aria-current="page"' : ''} aria-label="${label}">
    <span class="tico">${icon(ic)}${ic === 'clock' && wantedCount ? `<i class="tdot">${wantedCount > 99 ? '99+' : wantedCount}</i>` : ''}</span><span class="tlbl">${label}</span></a>`).join('')}</div>`;
}

// Estrenos del mes: pestañas y lista con «Añadir» a Por descargar.
// ♡ Seguir: favoritos de lo que aún no tienes (avisa cuando se confirma la fecha o sale la temporada nueva).
export const heartBtn = (key, on, attr = 'data-follow') => `<button class="heart${on ? ' on' : ''}" ${attr}="${esc(key)}" aria-pressed="${on}" aria-label="${on ? 'Dejar de seguir' : 'Seguir'}">${icon('heart')}</button>`;

export const ESTRENO_TABS = [['todo', 'Todo'], ['series', 'Series'], ['peliculas', 'Películas'], ['cines', 'Cines'], ['juegos', 'Juegos']];
export function estrenosView(st, label, platformNames) {
  const [mes, , anio] = label.split(' ');
  return `${bar({ title: 'Estrenos', back: '#/', settings: true })}<main>
    <div class="monthnav">
      <button class="icon-btn" data-month="0" aria-label="Mes actual"${st.off === 0 ? ' disabled' : ''}>${icon('back')}</button>
      <div><b>${esc(mes[0].toUpperCase() + mes.slice(1))}</b><small>${esc(anio)}</small></div>
      <button class="icon-btn fwdbtn" data-month="1" aria-label="Mes siguiente"${st.off === 1 ? ' disabled' : ''}>${icon('back')}</button>
    </div>
    <p class="lede">Plataformas: ${esc(platformNames.join(', ') || 'ninguna')} · <a href="#/ajustes">cambiar</a></p>
    <div class="filters">${ESTRENO_TABS.map(([v, l]) => `<button class="chip${st.tab === v ? ' on' : ''}" data-etab="${v}">${l}</button>`).join('')}</div>
    <div id="est-list"><p class="empty">Buscando estrenos…</p></div></main>`;
}
const estPoster = (x, g) => `<div class="poster${x.kind === 'game' ? ' sq' : ''}" style="--h:${g.hue}">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="init">${esc(g.initials)}</span></div>`;
const estTag = (x) => (x.kind === 'series' ? (x.newShow ? 'Serie nueva' : `Temporada ${x.season}`) : null);
export function estrenosListHtml(sections, state, fmt, today, followed = new Set()) {
  const body = sections.filter(([, l]) => l.length).map(([name, list]) => `<h2 class="sec">${esc(name)} <span class="count">${list.length}</span></h2>
    ${list.map((x) => {
      const g = generatedCover(x.title, x.kind);
      const s = state[x.key];
      return `<div class="crow est" data-estrow="${esc(x.key)}" role="button" tabindex="0">
        ${estPoster(x, g)}
        <div class="ctext"><b>${esc(x.title)}</b><small>${esc([`${x.date < today ? 'Salió' : 'Sale'} el ${fmt(x.date)}`, x.platformName, estTag(x)].filter(Boolean).join(' · '))}</small></div>
        ${s === 'owned' ? '<span class="badge">ya lo tienes</span>' : `${heartBtn(x.key, followed.has(x.key))}${s === 'wanted' ? '<span class="badge want">por descargar</span>' : `<button class="btn ghost" data-est="${esc(x.key)}">Añadir</button>`}`}</div>`;
    }).join('')}`).join('');
  return body || '<p class="empty">No encontré estrenos para esto este mes.</p>';
}
// Ficha rápida de un estreno (hoja que sube desde abajo).
export function estrenoSheet(x, fmt, following = false, o = {}) {
  const g = generatedCover(x.title, x.kind);
  const have = o.seasons?.length ? `<small class="have">Tienes ${o.seasons.length === 1 ? `la T${o.seasons[0]}` : seasonRange(o.seasons)} · te falta la T${x.season}</small>` : '';
  const meta = [fmt(x.date), x.platformName ?? (x.kind === 'movie' ? 'Cines' : null), estTag(x)].filter(Boolean).join(' · ');
  return `<div class="sheet" id="est-sheet" role="dialog" aria-label="${esc(x.title)}"><div class="estsheet">
    <div class="esthead">${estPoster(x, g)}<div><strong>${esc(x.title)}</strong>${x.alt?.[0] ? `<small>${esc(x.alt[0])}</small>` : ''}<small>${esc(meta)}</small>${have}<small id="est-gen"></small></div></div>
    <p class="estsyn" id="est-syn">Cargando sinopsis…</p>
    <button class="btn" id="est-add">${o.seasons?.length ? `Añadir T${x.season} a Por descargar` : 'Añadir a Por descargar'}</button>
    <button class="btn ghost followbtn${following ? ' on' : ''}" id="est-follow">${icon('heart')}<span>${following ? 'Siguiendo' : 'Seguir y avisarme'}</span></button>
    ${o.hideable ? '<button class="btn ghost" id="est-hide">No me interesa</button>' : ''}
    <button class="btn ghost" data-close>Cerrar</button></div></div>`;
}
// «T1–T3» o «T1, T3 y T4».
function seasonRange(n) {
  const run = n.every((v, i) => i === 0 || v === n[i - 1] + 1);
  return run ? `T${n[0]}–T${n[n.length - 1]}` : `${n.slice(0, -1).map((v) => `T${v}`).join(', ')} y T${n[n.length - 1]}`;
}

export function addWantedSheet(r, cols, defaultKey) {
  return `<div class="sheet" id="action-sheet" role="dialog" aria-label="Añadir a Por descargar"><div>
    <strong>Añadir «${esc(r.title)}»${r.year ? ` (${r.year})` : ''}</strong>
    <label class="lbl" for="add-col">Colección</label>
    <select id="add-col" class="field">${cols.map((c) => `<option value="${esc(c.key)}"${c.key === defaultKey ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
      <option value="__new">Nueva colección…</option></select>
    <input id="add-col-name" class="field" placeholder="Nombre de la colección nueva" hidden>
    <label class="lbl" for="add-folder">Carpeta</label>
    <select id="add-folder" class="field"></select>
    <input id="add-folder-name" class="field" placeholder="Nombre de la carpeta" value="Por descargar">
    <div id="sitesbox"></div>
    <button class="btn" data-ok="1">Añadir a Por descargar</button>
    <button class="btn ghost" data-ok="">Cancelar</button></div></div>`;
}

export function folderOptions(paths) {
  return `<option value="__new" selected>Carpeta nueva (escribe su nombre)</option><option value="">Sin carpeta</option>${paths.map((p, i) => `<option value="${i}">${esc(p.join(' › '))}</option>`).join('')}`;
}

// En tus sitios: en cuáles de los sitios guardados está ese título, con enlace para abrir la página.
export function sitesBoxHtml(sites, results = {}) {
  if (!sites.length) return '';
  const rows = sites.map((u) => {
    const r = results[u];
    const right = !r ? '<span>Buscando…</span>'
      : r.status === 'found' ? `<a class="sitego" href="${esc(r.url)}" data-ext title="${esc(r.text)}">Está · Abrir</a>`
      : r.status === 'none' ? '<span>No está</span>' : `<span title="${esc(r.why)}">No abre</span>`;
    return `<div><b>${esc(siteName(u))}</b>${right}</div>`;
  }).join('');
  const found = sites.filter((u) => results[u]?.status === 'found').length, done = sites.every((u) => results[u]);
  const sum = done ? (found ? `Está en ${plural(found, 'sitio', 'sitios')}.` : 'Todavía no está en ninguno de tus sitios.') : 'Buscando en tus sitios…';
  return `<div class="relbox sitebox"><strong>En tus sitios</strong>${rows}<small>${sum}</small></div>`;
}

// Estreno de un título «por descargar»: en cines, en digital y de dónde sale la fecha.
export function releaseBoxHtml(r, fmt, loading) {
  if (loading && !r) return '<div class="relbox"><small>Buscando fechas de estreno…</small></div>';
  if (!r || (!r.theater && !r.digital)) return '<div class="relbox"><small>Sin fechas de estreno todavía.</small></div>';
  const dig = r.digital ? `${r.digitalConfirmed ? '' : '~'}${fmt(r.digital)}` : 'sin fecha';
  const src = r.digitalConfirmed ? `confirmada (${esc(r.digitalSource)})` : r.digital ? 'estimada: unos 60 días después del cine' : '';
  return `<div class="relbox"><div><span>En cines</span><b>${r.theater ? fmt(r.theater) : 'sin fecha'}</b></div>
    <div><span>En digital</span><b>${dig}</b></div>${src ? `<small>Fecha digital ${src}. Te aviso cuando se confirme o salga.</small>` : ''}</div>`;
}

// Episodios ya emitidos que no tienes y el próximo que sale.
export function episodesBoxHtml(ep, fmt) {
  if (!ep || (!ep.newCount && !ep.next)) return '';
  const rows = [];
  if (ep.newCount) rows.push(`<div><span>Episodios nuevos</span><b>${ep.newCount} (${esc(ep.newList.join(', '))}${ep.newCount > ep.newList.length ? '…' : ''})</b></div>`);
  if (ep.next) rows.push(`<div><span>Próximo</span><b>T${ep.next.season}E${ep.next.number}${ep.next.date ? ` · ${fmt(ep.next.date)}` : ''}</b></div>`);
  return `<div class="relbox">${rows.join('')}<small>Según TVMaze, comparado con tu listado.</small></div>`;
}

// Películas de la saga que no tienes.
export function sagaGapsHtml(state) {
  if (!state) return '<div class="saga-gaps"><button class="btn ghost" id="saga-check">¿Qué me falta de esta saga?</button></div>';
  if (state.loading) return '<div class="saga-gaps"><p class="empty">Buscando la saga…</p></div>';
  if (!state.list.length) return `<div class="saga-gaps"><p class="empty">${state.found ? 'Tienes toda la saga.' : 'No encontré esta saga en Wikidata.'}</p></div>`;
  return `<div class="saga-gaps"><h2 class="sec">Te falta <span class="count">${state.list.length}</span></h2>
    ${state.list.map((f, i) => `<div class="crow ghost"><div class="ctext"><b>${esc(f.title)}</b><small>${[f.year, f.upcoming ? 'próximamente' : ''].filter(Boolean).join(' · ')}</small></div>
      ${f.wanted ? '<span class="badge want">Por descargar</span>' : `<button class="btn ghost" data-gap="${i}">Añadir</button>`}</div>`).join('')}</div>`;
}

export function wantedView(groups, releaseLine) {
  const body = groups.length ? groups.map(([name, list]) => `<h2 class="sec">${esc(name)} <span class="count">${list.length}</span></h2>
    ${list.map((it) => {
      const g = generatedCover(it.title, it.kind);
      return `<div class="crow" role="link" tabindex="0" data-href="#/i/${encodeURIComponent(it.id)}" data-prow>
        <div class="poster" data-cover="${esc(it.id)}" style="--h:${g.hue}"><span class="art"></span><span class="init">${esc(g.initials)}</span></div>
        <div class="ctext"><b>${esc(it.title)}</b><small>${esc([it.year, ...(it.path ?? [])].filter(Boolean).join(' · '))}</small>
          ${releaseLine(it) ? `<small class="rel">${releaseLine(it)}</small>` : ''}</div></div>`;
    }).join('')}`).join('')
    : '<p class="empty">Nada por descargar. Usa «Buscar en internet» para añadir títulos.</p>';
  return `${bar({ title: 'Por descargar', back: '#/', settings: true })}<main>
    <p><a class="btn ghost" href="#/buscar">Buscar en internet</a></p>${body}</main>`;
}
