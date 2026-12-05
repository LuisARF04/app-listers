// Convierte el árbol de un listado (parser.js) en la lista de elementos del catálogo.
import { cleanTitle, parseEpisode, parseNsp, fileTitle } from './titles.js';
import { mediaInfo, isAiring } from './media.js';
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
    marvel: 'marvel', dc: 'dc',
    novela: 'novelas', novelas: 'novelas',
    juego: 'juegos', juegos: 'juegos',
    programa: 'programas', programas: 'programas',
  };
  for (const t of tokens) if (table[t]) return table[t];
  return null;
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

// Archivos directos como temporada "Única" + cada carpeta (aplanada) con archivos.
function seasonsOf(dir, titleSeason) {
  const seasons = [];
  if (dir.files.length) seasons.push(makeSeason('Única', titleSeason, dir.files));
  const walk = (d) => {
    for (const [name, sub] of d.dirs) {
      if (sub.files.length) seasons.push(makeSeason(name, cleanTitle(name).season, sub.files));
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
    kind: 'tool',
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
export const CATALOG_VERSION = 2;

export function buildCatalog(root, collection) {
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
            seasons: series ? seasonsOf(dir, cleanTitle(name).season) : [],
          }),
        );
      }
      for (const f of gDir.files) items.push(toolItem(collection, f, group));
    }
  } else if (collection === 'juegos') {
    for (const [name, dir] of root.dirs) {
      items.push(baseItem(collection, 'game', name, dir, { details: gameDetails(dir) }));
    }
  } else if (collection === 'programas') {
    for (const [name, dir] of root.dirs) {
      const c = cleanTitle(name);
      items.push(baseItem(collection, 'program', name, dir, { version: c.version, id: itemId(collection, c.title, c.version) }));
    }
  }

  for (const f of root.files) items.push(toolItem(collection, f));
  return dedupe(items);
}
