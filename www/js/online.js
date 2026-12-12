// Buscador global (en internet) y lista «Por descargar».
import { req } from './covers.js';

const q = encodeURIComponent;
const W = 'https://www.wikidata.org/w/api.php?';
const imdbImg = (u) => (u ? u.replace(/\._V1_.*\.jpg$/, '._V1_QL80_UX500_.jpg') : null);
const IMDB_TYPE = { movie: 'movie', tvMovie: 'movie', short: 'movie', video: 'movie', tvShort: 'movie', tvSpecial: 'movie', tvSeries: 'series', tvMiniSeries: 'series', videoGame: 'game' };
const yearIn = (t) => Number(/\b(?:19|20)\d{2}\b/.exec(t ?? '')?.[0]) || null;
const typeFromDesc = (d) => (/anime/i.test(d) ? 'anime' : /videojuego|video game/i.test(d) ? 'game' : /serie|telenovela|miniserie|sitcom|programa/i.test(d) ? 'series' : /pel[ií]cula|film|cortometraje/i.test(d) ? 'movie' : null);

async function imdbSearch(query, fetcher) {
  const j = await req(fetcher, `https://v3.sg.media-imdb.com/suggestion/x/${q(query)}.json`);
  return (j?.d ?? []).filter((d) => /^tt\d+$/.test(d.id ?? '') && IMDB_TYPE[d.qid]).map((d) => ({
    key: `imdb:${d.id}`, title: d.l, alt: [], year: d.y ?? null, type: IMDB_TYPE[d.qid], imdb: d.id, poster: imdbImg(d.i?.imageUrl), source: 'IMDb',
  }));
}

// Títulos en español: Wikidata los conoce por su nombre aquí y guarda su ID de IMDb.
async function spanishSearch(query, fetcher) {
  const s = await req(fetcher, `${W}action=wbsearchentities&search=${q(query)}&language=es&uselang=es&type=item&limit=7&format=json&origin=*`);
  const hits = (s?.search ?? []).filter((h) => typeFromDesc(h.description ?? '')).slice(0, 3);
  const ids = await Promise.all(hits.map(async (h) => (await req(fetcher, `${W}action=wbgetclaims&entity=${h.id}&property=P345&format=json&origin=*`))?.claims?.P345?.[0]?.mainsnak?.datavalue?.value));
  return hits.map((h, i) => (/^tt\d+$/.test(ids[i] ?? '') ? {
    key: `imdb:${ids[i]}`, title: h.label, alt: [], year: yearIn(h.description), type: typeFromDesc(h.description), imdb: ids[i], poster: null, source: 'Wikidata',
  } : null)).filter(Boolean);
}

async function anilistSearch(query, fetcher) {
  const body = JSON.stringify({ query: 'query($s:String){Page(perPage:6){media(search:$s,type:ANIME){id title{romaji english} startDate{year} coverImage{large}}}}', variables: { s: query } });
  const j = await req(fetcher, 'https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body });
  return (j?.data?.Page?.media ?? []).map((m) => ({
    key: `anilist:${m.id}`, title: m.title?.english ?? m.title?.romaji, alt: [m.title?.romaji].filter(Boolean), year: m.startDate?.year ?? null,
    type: 'anime', anilist: m.id, poster: m.coverImage?.large ?? null, source: 'AniList',
  }));
}

async function eshopSearch(query, fetcher) {
  const j = await req(fetcher, `https://searching.nintendo-europe.com/es/select?q=${q(query)}&fq=${q('type:GAME AND playable_on_txt:"HAC"')}&rows=12&wt=json`);
  return (j?.response?.docs ?? []).map((d) => ({
    key: `eshop:${d.fs_id ?? d.title}`, title: d.title, alt: [], year: yearIn(d.dates_released_dts?.[0]), type: 'game', poster: d.image_url_sq_s ?? d.image_url ?? null, source: 'eShop',
  }));
}

// Juegos de Switch del catálogo que trae la app (nombre, portada y año): funciona aunque el eShop no responda.
const switchIndexes = new WeakMap();
const normName = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[™®©]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export async function switchLocalSearch(query, fetcher, limit = 8) {
  if (!switchIndexes.has(fetcher)) {
    switchIndexes.set(fetcher, fetcher('data/switch-icons.json').then((r) => r.json()).then((d) => Object.values(d ?? {}).map(([name, hash, year]) => [normName(name), name, hash, year]))
      .catch(() => { switchIndexes.delete(fetcher); return []; }));
  }
  const switchIndex = switchIndexes.get(fetcher);
  const words = normName(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const list = (await switchIndex).filter(([n]) => words.every((w) => n.includes(w)) && !/switch 2 edition/.test(n));
  return list.sort((a, b) => a[0].length - b[0].length).slice(0, limit).map(([, name, hash, year]) => ({
    key: `switch:${normName(name)}`, title: name.replace(/[™®©]/g, ''), alt: [], year: year ?? null, type: 'game', poster: `https://img-eshop.cdn.nintendo.net/i/${hash}.jpg`, source: 'Switch',
  }));
}

export async function searchOnline(query, type = 'all', fetcher) {
  const want = (t) => type === 'all' || type === t;
  const jobs = [];
  if (want('movie') || want('series') || want('game')) jobs.push(imdbSearch(query, fetcher));
  if (want('movie') || want('series')) jobs.push(spanishSearch(query, fetcher));
  if (want('anime')) jobs.push(anilistSearch(query, fetcher));
  if (want('game')) jobs.push(eshopSearch(query, fetcher), switchLocalSearch(query, fetcher));
  const lists = await Promise.all(jobs.map((p) => p.catch(() => [])));
  const out = new Map();
  for (const r of lists.flat()) {
    if (!want(r.type)) continue;
    const prev = out.get(r.key);
    if (!prev) { out.set(r.key, { ...r }); continue; }
    // Mismo título por dos caminos: se queda el nombre en español y el póster que haya.
    if (r.source === 'Wikidata' && r.title !== prev.title) { prev.alt = [...new Set([...prev.alt, prev.title])]; prev.title = r.title; }
    prev.poster = prev.poster ?? r.poster;
    prev.year = prev.year ?? r.year;
  }
  const list = [...out.values()];
  // Pósters que faltan (títulos llegados solo por Wikidata): se piden a IMDb por su ID.
  await Promise.all(list.filter((r) => !r.poster && r.imdb).map(async (r) => {
    try {
      const j = await req(fetcher, `https://v3.sg.media-imdb.com/suggestion/x/${r.imdb}.json`);
      const d = (j?.d ?? []).find((x) => x.id === r.imdb) ?? j?.d?.[0];
      r.poster = imdbImg(d?.i?.imageUrl);
      if (d?.l && d.l !== r.title) r.alt = [...new Set([...r.alt, d.l])];
      r.year = r.year ?? d?.y ?? null;
    } catch { /* sin póster */ }
  }));
  return list;
}

export function wantedFromResult(r, { collection, path = [], season = false }) {
  const sn = season && r.season ? r.season : null;
  return {
    id: `w-${r.key.replace(/[^a-z0-9]+/gi, '-')}${sn ? `-t${sn}` : ''}`,
    ...(sn ? { season: sn } : {}),
    title: r.title, alt: r.alt ?? [], year: r.year ?? null,
    kind: r.type === 'anime' ? 'series' : r.type,
    anime: r.type === 'anime',
    collection, path,
    poster: r.poster ?? null, imdb: r.imdb ?? null, anilist: r.anilist ?? null,
    addedAt: Date.now(),
  };
}

const EMPTY_MEDIA = { qualities: [], sources: [], codecs: [], hdr: [], extras: [], audio: [], subs: false };
// Los títulos «por descargar» se ven en su colección y carpeta como uno más, marcados.
export function applyWanted(collections, wanted = []) {
  const out = Object.fromEntries(Object.entries(collections).map(([k, c]) => [k, { ...c, items: [...(c.items ?? [])] }]));
  for (const w of wanted) {
    out[w.collection] ??= { meta: { custom: true }, items: [] };
    out[w.collection].items.push({
      id: w.id, collection: w.collection, kind: w.kind, title: w.season ? `${w.title} – Temporada ${w.season}` : w.title, year: w.year, years: null, wantedSeason: w.season ?? null,
      group: w.path?.[0] ?? null, path: w.path ?? [], version: null, seasons: [], files: 0, bytes: 0, emptyFiles: 0,
      airing: false, media: EMPTY_MEDIA, status: 'wanted', wanted: true,
      poster: w.poster, imdb: w.imdb, anilist: w.anilist, altTitle: w.alt?.[0],
    });
  }
  return out;
}

// ¿Es el mismo título? Sin artículos ni palabras de relleno («The», «El», «de»…): así «The Gallerist» no es «The Drama».
const FILLER = new Set(['the', 'a', 'an', 'el', 'la', 'los', 'las', 'lo', 'un', 'una', 'de', 'del', 'of', 'and', 'y', 'le', 'les', 'il', 'der', 'die', 'das']);
const words = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !FILLER.has(w));
export function sameTitle(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  if (x.join('') === y.join('')) return true;
  if (x.length === 1 || y.length === 1) return false;
  const B = new Set(y);
  return x.filter((w) => B.has(w)).length / Math.max(x.length, y.length) >= 0.75;
}
const kindGroup = (k) => (k === 'movie' ? 'movie' : k === 'game' ? 'game' : 'series');
const findSame = (w, items) => items.find((i) => !i.wanted && kindGroup(i.kind) === kindGroup(w.kind)
  && (!w.year || !i.year || Math.abs(w.year - i.year) <= 1 || (kindGroup(w.kind) === 'series' && w.season))
  && [w.title, ...(w.alt ?? [])].some((t) => [i.title, i.altTitle].some((n) => n && sameTitle(t, n))));
const seasonNums = (i) => (i.seasons ?? []).map((x) => x.number ?? 1);

// Temporadas que tienes de esa serie (ordenadas), o null si no la tienes.
export function ownedSeasons(w, items = []) {
  const item = findSame({ ...w, season: w.season ?? 1 }, items);
  return item ? [...new Set(seasonNums(item).length ? seasonNums(item) : [1])].sort((a, b) => a - b) : null;
}

// Lo que estaba «por descargar» y ya aparece en algún listado (mismo nombre, en español o inglés, y año).
// Una temporada concreta solo cuenta como tuya si tienes esa temporada.
export function markOwned(wanted = [], items = []) {
  const owned = [];
  const remaining = [];
  for (const w of wanted) {
    let item = findSame(w, items);
    if (item && w.season && kindGroup(w.kind) === 'series' && !seasonNums(item).includes(w.season)) item = null;
    if (item) owned.push({ wanted: w, item }); else remaining.push(w);
  }
  return { owned, remaining };
}
