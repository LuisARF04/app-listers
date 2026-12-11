// Convierte el árbol de un listado (parser.js) en la lista de elementos del catálogo.
import { cleanTitle, parseEpisode, parseNsp, fileTitle } from './titles.js';
import { mediaInfo, isAiring } from './media.js';
import { parseLst } from './parser.js';
const EMISION = /\s*[\[(]?\s*en\s+emisi[oó]n\s*[\])]?/gi;
const noMark = (n) => n.replace(EMISION, '').trim();

const norm = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function itemId(collection, title, year) {
  const slug = norm(title).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${collection}:${slug}:${year ?? ''}`;
}

export function collectionFromFilename(name) {
  const tokens = norm(name).split(/[^a-z0-9]+/).filter(Boolean);
  const table = {
    anime: 'animes', animes: 'animes',
    serie: 'series', series: 'series',
    pelicula: 'peliculas', peliculas: 'peliculas', pelis: 'peliculas',
    marvel: 'marvel', dc: 'dc',
    novela: 'novelas', novelas: 'novelas',
    juego: 'juegos', juegos: 'juegos',
    programa: 'programas', programas: 'programas',
  };
  for (const t of tokens) if (table[t]) return table[t];
  return null;
}

// Un listado puede venir en varias partes: «Series [HD].lst», «Series [HD]-1.lst», «Series [HD]-2.lst»…
export function partKey(fileName) {
  const m = /-(\d+)\.[^.]+$/.exec(String(fileName));
  return `part${m ? Number(m[1]) : 0}`;
}

export function episodeRanges(nums) {
  const ints = [...new Set(nums.filter(Number.isInteger))].sort((a, b) => a - b);
  const decimals = [...new Set(nums.filter((n) => !Number.isInteger(n)))];
  const parts = [];
  for (let i = 0; i < ints.length; ) {
    let j = i;
    while (j + 1 < ints.length && ints[j + 1] === ints[j] + 1) j++;
    parts.push({ at: ints[i], text: j > i ? `${ints[i]}-${ints[j]}` : String(ints[i]) });
    i = j + 1;
  }
  for (const d of decimals) parts.push({ at: d, text: String(d) });
  return parts.sort((a, b) => a.at - b.at).map((p) => p.text);
}

export function searchItems(items, query) {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return items;
  return items.filter((it) => {
    const hay = norm(`${it.title} ${it.group ?? ''}`);
    return tokens.every((t) => hay.includes(t));
  });
}

function allFiles(dir, out = []) {
  out.push(...dir.files);
  for (const d of dir.dirs.values()) allFiles(d, out);
  return out;
}

function statusOf(files, empty) {
  if (files === 0 || empty === files) return 'empty';
  return empty > 0 ? 'partial' : 'complete';
}

function makeSeason(label, number, files) {
  const eps = files.map((f) => parseEpisode(f.name));
  const nums = eps.filter((e) => e.isVideo && e.episode !== null).map((e) => e.episode);
  return {
    label: noMark(label),
    airing: isAiring(label),
    media: mediaInfo(files.map((f) => f.name)),
    number,
    episodes: eps.filter((e) => e.isVideo).length,
    bytes: files.reduce((s, f) => s + f.size, 0),
    emptyFiles: files.filter((f) => f.size === 0).length,
    ranges: episodeRanges(nums),
  };
}

function seasonNumberOf(name) {
  const c = cleanTitle(name).season;
  if (c != null) return c;
  const m = /^\s*(?:T|S|Temporada\s*|Season\s*)0*(\d{1,2})\s*$/i.exec(name);
  return m ? Number(m[1]) : null;
}

// Archivos directos como temporada "Única" + cada carpeta (aplanada) con archivos.
function seasonsOf(dir, titleSeason) {
  const seasons = [];
  const hasVideo = (files) => files.some((f) => parseEpisode(f.name).isVideo);
  if (hasVideo(dir.files)) seasons.push(makeSeason('Única', titleSeason, dir.files));
  const walk = (d) => {
    for (const [name, sub] of d.dirs) {
      if (hasVideo(sub.files)) seasons.push(makeSeason(name, seasonNumberOf(name), sub.files));
      walk(sub);
    }
  };
  walk(dir);
  return seasons;
}

const key = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
// El nombre más repetido entre los archivos, si es distinto del de la carpeta (sirve para buscar en el otro idioma).
function altTitleOf(title, files) {
  const count = new Map();
  for (const f of files) {
    const t = fileTitle(f.name);
    if (t) count.set(t, (count.get(t) ?? 0) + 1);
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!best || key(best) === key(title)) return undefined;
  // Un trozo del nombre de la carpeta («Assassins» de «Assassins Creed…») no aporta y puede confundir.
  const words = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const mine = new Set(words(title));
  const alt = words(best);
  if (alt.length < mine.size && alt.every((w) => mine.has(w))) return undefined;
  return best;
}

function baseItem(collection, kind, folderName, dir, extra = {}) {
  const c = cleanTitle(noMark(folderName));
  const files = allFiles(dir);
  const emptyFiles = files.filter((f) => f.size === 0).length;
  const airing = isAiring(folderName) || (extra.seasons ?? []).some((x) => x.airing);
  const status = statusOf(files.length, emptyFiles);
  return {
    id: itemId(collection, c.title, c.year),
    collection,
    kind,
    title: c.title,
    year: c.year,
    years: c.years,
    group: null,
    version: null,
    seasons: [],
    files: files.length,
    bytes: files.reduce((s, f) => s + f.size, 0),
    emptyFiles,
    airing,
    media: mediaInfo(files.map((f) => f.name)),
    status: airing && status !== 'empty' ? 'airing' : status,
    ...(kind !== 'program' && altTitleOf(c.title, files) ? { altTitle: altTitleOf(c.title, files) } : {}),
    ...extra,
  };
}

function toolItem(collection, file, group = null) {
  const title = file.name.replace(/\.[^.]+$/, '');
  return {
    id: itemId(collection, title, null),
    collection,
    // En Programas, un instalador suelto es un programa (y busca su icono); en otras colecciones es una herramienta.
    kind: collection === 'programas' ? 'program' : 'tool',
    title,
    year: null,
    years: null,
    group,
    version: null,
    seasons: [],
    files: 1,
    bytes: file.size,
    emptyFiles: file.size === 0 ? 1 : 0,
    airing: false,
    media: mediaInfo([file.name]),
    status: file.size === 0 ? 'empty' : 'complete',
  };
}

const cmpVersion = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

function gameDetails(dir) {
  const d = { base: 0, updates: 0, dlc: 0, latestVersion: null };
  const walk = (cur, inDlc) => {
    for (const f of cur.files) {
      if (!/\.(nsp|nsz|xci|xcz)$/i.test(f.name)) continue;
      const p = parseNsp(f.name);
      const kind = inDlc ? 'dlc' : p.kind;
      if (kind === 'dlc') d.dlc++;
      else if (kind === 'update') d.updates++;
      else d.base++;
      const v = p.version ?? f.name.match(/_v(\d+(?:\.\d+)+)/i)?.[1] ?? null;
      if (v && (!d.latestVersion || cmpVersion(v, d.latestVersion) > 0)) d.latestVersion = v;
    }
    for (const [name, sub] of cur.dirs) walk(sub, inDlc || /dlc/i.test(name));
  };
  walk(dir, false);
  return d;
}

function isSeries(folderName, dir) {
  if (cleanTitle(folderName).season !== null) return true;
  if ([...dir.dirs.values()].some((s) => allFiles(s).length)) return true;
  return dir.files.filter((f) => parseEpisode(f.name).episode !== null).length >= 2;
}

function dedupe(items) {
  const seen = new Map();
  for (const it of items) {
    const n = (seen.get(it.id) ?? 0) + 1;
    seen.set(it.id, n);
    if (n > 1) it.id = `${it.id}~${n}`;
  }
  return items;
}

// Sube cuando cambia lo que se calcula de cada título: los listados guardados se reconstruyen.
export const CATALOG_VERSION = 8; // 8: Dual = latino + cualquier otro idioma

// Las carpetas de tráilers no forman parte del título (ni son temporadas).
function pruneTrailers(dir) {
  for (const [name, d] of [...dir.dirs]) {
    if (/^\s*trailers?\b/i.test(name)) dir.dirs.delete(name);
    else pruneTrailers(d);
  }
}

export function buildCatalog(root, collection) {
  pruneTrailers(root);
  const items = [];

  if (collection === 'animes' || collection === 'novelas') {
    for (const [name, dir] of root.dirs) {
      const season = cleanTitle(name).season;
      items.push(baseItem(collection, 'series', name, dir, { seasons: seasonsOf(dir, season) }));
    }
  } else if (collection === 'marvel' || collection === 'dc') {
    for (const [gName, gDir] of root.dirs) {
      const group = cleanTitle(gName).title;
      for (const [name, dir] of gDir.dirs) {
        const series = isSeries(name, dir);
        items.push(
          baseItem(collection, series ? 'series' : 'movie', name, dir, {
            group,
            path: [group],
            seasons: series ? seasonsOf(dir, cleanTitle(name).season) : [],
          }),
        );
      }
      for (const f of gDir.files) items.push(toolItem(collection, f, group));
    }
  } else if (collection === 'juegos') {
    for (const [name, dir] of root.dirs) {
      // Title ID del juego base (lo trae el nombre del archivo .nsp): sirve para su icono oficial.
      const titleId = allFiles(dir).map((f) => parseNsp(f.name)).find((p) => p.titleId && p.kind === 'base')?.titleId;
      items.push(baseItem(collection, 'game', name, dir, { details: gameDetails(dir), ...(titleId ? { titleId } : {}) }));
    }
  } else if (collection === 'programas') {
    for (const [name, dir] of root.dirs) {
      const c = cleanTitle(name);
      items.push(baseItem(collection, 'program', name, dir, { version: c.version, id: itemId(collection, c.title, c.version) }));
    }
  }

  if (collection === 'series') {
    for (const [name, dir] of root.dirs) items.push(baseItem(collection, 'series', name, dir, { seasons: seasonsOf(dir, cleanTitle(name).season) }));
    for (const f of root.files) items.push(toolItem(collection, f));
    return alphabetical(dedupe(mergeSeries(items)));
  }
  if (collection === 'peliculas') return dedupe(sortGroupsAlphabetically(moviesOf(root, collection)));

  for (const f of root.files) items.push(toolItem(collection, f));
  // Marvel y DC siguen el orden del listado (cronológico); el resto, alfabético.
  return ['marvel', 'dc'].includes(collection) ? dedupe(items) : alphabetical(dedupe(items));
}

const byTitle = (a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base', numeric: true });
const alphabetical = (items) => [...items].sort(byTitle);
// En Películas, cada carpeta normal va en orden alfabético; dentro de una saga se respeta su orden.
function sortGroupsAlphabetically(items) {
  const groups = new Map();
  for (const it of items) {
    const key = (it.path ?? []).join('\u0000');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  return [...groups.values()].flatMap((list) => (list[0].path?.length > 1 ? list : alphabetical(list)));
}

// Varias partes de un mismo listado se juntan en un solo árbol antes de construir el catálogo.
function mergeTree(into, from) {
  into.files.push(...from.files);
  for (const [name, d] of from.dirs) {
    if (into.dirs.has(name)) mergeTree(into.dirs.get(name), d);
    else into.dirs.set(name, d);
  }
  return into;
}

export function buildCatalogFromTexts(texts, collection) {
  const root = texts.map((t) => parseLst(t).root).reduce((a, b) => mergeTree(a, b));
  return buildCatalog(root, collection);
}

// Series repartidas: «House of the Dragon [Temporada 3]» se une a «House of the Dragon»; y una temporada
// suelta cuyo nombre es el principio de otra serie («High Potential [Temporada 2]») también.
const words = (t) => norm(t).split(/[^a-z0-9]+/).filter(Boolean);
function mergeSeries(items) {
  const out = [];
  for (const it of items) {
    const w = words(it.title);
    const explicitSeason = it.seasons.length === 1 && it.seasons[0].number != null;
    const target = out.find((o) => {
      const ow = words(o.title);
      if (ow.join(' ') === w.join(' ')) return true;
      if (!explicitSeason) return false;
      return w.length < ow.length && w.every((x, i) => ow[i] === x);
    });
    if (!target) { out.push(it); continue; }
    target.seasons = [...target.seasons, ...it.seasons].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
    target.files += it.files;
    target.bytes += it.bytes;
    target.emptyFiles += it.emptyFiles;
    target.airing = target.airing || it.airing;
    const ys = [target.year, it.year, ...String(target.years ?? '').split('-'), ...String(it.years ?? '').split('-')].map(Number).filter(Boolean);
    if (ys.length) { const lo = Math.min(...ys), hi = Math.max(...ys); target.years = lo === hi ? String(lo) : `${lo}-${hi}`; }
    target.media = Object.fromEntries(Object.keys(target.media).map((k) => [k, Array.isArray(target.media[k])
      ? [...new Set([...target.media[k], ...(it.media[k] ?? [])])] : target.media[k] || it.media[k]]));
    const st = statusOf(target.files, target.emptyFiles);
    target.status = target.airing && st !== 'empty' ? 'airing' : st;
  }
  return out;
}

// Películas: carpetas del listado como subcarpetas; dentro, una saga es una carpeta con varias películas.
const VIDEO = /\.(mkv|mp4|avi|m4v|mov|wmv|ts)$/i;
function movieName(raw) {
  const c = cleanTitle(raw);
  if (c.year) return `${c.title} [${c.year}]`;
  const y = /[\[(]((?:19|20)\d{2})[\])]/.exec(raw)?.[1] ?? /\b((?:19|20)\d{2})\b/.exec(raw)?.[1];
  const t = fileTitle(`${raw}.mkv`) ?? c.title;
  return y ? `${t} [${y}]` : t;
}
function movieFromFile(collection, f, path) {
  const name = movieName(f.name.replace(/\.[^.]+$/, ''));
  return { ...baseItem(collection, 'movie', name, { files: [f], dirs: new Map() }), group: path[0], path };
}
function groupLabel(raw) {
  const c = cleanTitle(raw);
  const extra = [...raw.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]).filter((x) => !/^(HD|IMAX HD|MKV|60 FPS HD)$/i.test(x));
  if (!extra.length) return c.title;
  return /^\d{4}(-\d{4})?$/.test(extra[0]) ? `${c.title} ${extra[0]}` : extra[0];
}
// Orden dentro de una saga: el número que lleva delante la carpeta («02. Shrek 2») o, si no tiene, el año.
const orderPrefix = (raw) => { const m = /^\s*(\d+(?:\.\d+)?)\s*[.\-_)]/.exec(raw); return m ? Number(m[1]) : null; };
function sortSaga(list) {
  return list.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || (a.year ?? 1e9) - (b.year ?? 1e9) || a.title.localeCompare(b.title, 'es'));
}
// Años que cubre una carpeta de grupo («Películas [HD] [1955-2025]» → 1955-2025).
function groupYears(raw) {
  const m = /\[((?:19|20)\d{2})(?:-((?:19|20)\d{2}))?\]/.exec(raw);
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null;
}

function moviesOf(root, collection) {
  const items = [];
  const ranges = [];
  const videosIn = (d) => d.files.filter((f) => VIDEO.test(f.name));
  for (const [gName, gDir] of root.dirs) {
    const group = groupLabel(gName);
    const yr = groupYears(gName);
    if (yr) ranges.push([group, ...yr]);
    for (const [name, dir] of gDir.dirs) {
      const subWithVideo = [...dir.dirs].filter(([, d]) => videosIn(d).length || [...d.dirs.values()].some((x) => videosIn(x).length));
      const direct = videosIn(dir);
      const isSagaOfFiles = direct.length >= 2 && /\d{4}-\d{4}/.test(name);
      if (subWithVideo.length >= 2 || isSagaOfFiles) {
        const saga = cleanTitle(name).title;
        const path = [group, saga];
        const sagaItems = [];
        for (const [mName, mDir] of dir.dirs) sagaItems.push({ ...baseItem(collection, 'movie', movieName(mName), mDir), group, path, order: orderPrefix(mName) });
        for (const f of direct) sagaItems.push(movieFromFile(collection, f, path));
        items.push(...sortSaga(sagaItems));
      } else {
        items.push({ ...baseItem(collection, 'movie', movieName(name), dir), group, path: [group] });
      }
    }
    for (const f of videosIn(gDir)) items.push(movieFromFile(collection, f, [group]));
  }
  // Películas sueltas (sin carpeta): a la carpeta cuyo rango de años las incluye; solo sin año quedan aparte.
  for (const f of root.files.filter((x) => VIDEO.test(x.name))) {
    const it = movieFromFile(collection, f, ['Otras películas']);
    const g = it.year && ranges.find(([, lo, hi]) => it.year >= lo && it.year <= hi);
    items.push(g ? { ...it, group: g[0], path: [g[0]] } : it);
  }
  return items;
}
