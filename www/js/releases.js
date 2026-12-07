// Fechas de estreno (cines y digital), episodios nuevos de series en emisión y películas que faltan de una saga.
import { req, titleMatches } from './covers.js';
import { episodeRanges } from './catalog.js';

const q = encodeURIComponent;
const W = 'https://www.wikidata.org/w/api.php?';
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// Comparación estricta (la de carátulas es laxa: «Shrek 2» ≈ «Shrek»).
export const strictKey = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/\b(the|el|la|los|las|a|an)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const sameTitle = (a, b) => !!strictKey(a) && strictKey(a) === strictKey(b);
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const monthIdx = (name) => MONTHS.indexOf(String(name).toLowerCase()) + 1;
const addDays = (isoDate, n) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function getText(fetcher, url) {
  const r = await fetcher(url);
  if (r.status === 404) return null;
  if (!r.ok) throw Object.assign(new Error(`http-${r.status}`), { status: r.status });
  return r.text();
}

// Página «Digital Releases» de DVDsReleaseDates: encabezados con la fecha y, debajo, los títulos que salen ese día.
export function parseDigitalReleases(html) {
  const out = [];
  let date = null;
  const re = /(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})|<a[^>]+href="([^"]*\/movies\/\d+\/[^"]+)"[^>]*>([^<]{2,160})<\/a>/g;
  for (const m of String(html).matchAll(re)) {
    if (m[1]) { const mi = monthIdx(m[1]); date = mi ? iso(m[3], mi, m[2]) : date; continue; }
    const title = m[5].trim().replace(/&amp;/g, '&').replace(/&#0?39;/g, "'");
    if (!date || !title) continue;
    const url = m[4].startsWith('http') ? m[4] : `https://www.dvdsreleasedates.com${m[4]}`;
    if (!out.some((x) => x.url === url && x.date === date)) out.push({ title, date, url });
  }
  return out;
}

// En el texto de Wikipedia: la frase que habla del estreno en digital y su fecha.
export function digitalDateFromText(text) {
  for (const s of String(text).split(/(?<=[.!?])\s+/)) {
    if (!/digital|video on demand|\bPVOD\b|\bVOD\b/i.test(s)) continue;
    const a = /\b([A-Z][a-z]+)\s+(\d{1,2}),\s+((?:19|20)\d{2})\b/.exec(s);
    if (a && monthIdx(a[1])) return iso(a[3], monthIdx(a[1]), a[2]);
    const b = /\b(\d{1,2})\s+([A-Z][a-z]+)\s+((?:19|20)\d{2})\b/.exec(s);
    if (b && monthIdx(b[2])) return iso(b[3], monthIdx(b[2]), b[1]);
  }
  return null;
}

// Fecha en cines (Wikidata) y en digital: confirmada por Wikipedia o DVDsReleaseDates; si no, estimada (cines + 60 días).
export async function releaseInfo(w, fetcher, { digitalList = [] } = {}) {
  const info = { theater: null, digital: null, digitalSource: null, digitalConfirmed: false, checkedAt: Date.now() };
  let qid = w.qid ?? null;
  if (!qid && w.imdb) {
    const s = await req(fetcher, `${W}action=query&list=search&srsearch=haswbstatement%3AP345%3D${w.imdb}&srlimit=1&format=json&origin=*`);
    qid = s?.query?.search?.[0]?.title ?? null;
  }
  let enwiki = null;
  if (qid) {
    const c = await req(fetcher, `${W}action=wbgetclaims&entity=${qid}&property=P577&format=json&origin=*`);
    const dates = (c?.claims?.P577 ?? []).map((x) => /(\d{4})-(\d{2})-(\d{2})/.exec(x.mainsnak?.datavalue?.value?.time ?? '')).filter((m) => m && m[2] !== '00').map((m) => `${m[1]}-${m[2]}-${m[3] === '00' ? '01' : m[3]}`);
    info.theater = dates.sort()[0] ?? null;
    enwiki = (await req(fetcher, `${W}action=wbgetentities&ids=${qid}&props=sitelinks&sitefilter=enwiki&format=json&origin=*`))?.entities?.[qid]?.sitelinks?.enwiki?.title ?? null;
  }
  info.enwiki = enwiki;
  if (enwiki) {
    const j = await req(fetcher, `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${q(enwiki)}&format=json&origin=*`);
    const text = Object.values(j?.query?.pages ?? {})[0]?.extract ?? '';
    const d = digitalDateFromText(text);
    if (d) Object.assign(info, { digital: d, digitalSource: 'Wikipedia', digitalConfirmed: true });
  }
  if (!info.digital) {
    const hit = digitalList.find((x) => [w.title, ...(w.alt ?? [])].some((t) => sameTitle(t, x.title)));
    if (hit) Object.assign(info, { digital: hit.date, digitalSource: 'DVDsReleaseDates', digitalConfirmed: true });
  }
  if (!info.digital && info.theater) Object.assign(info, { digital: addDays(info.theater, 60), digitalSource: 'estimada', digitalConfirmed: false });
  return info;
}

export async function fetchDigitalList(fetcher) {
  const html = await getText(fetcher, 'https://www.dvdsreleasedates.com/digital-releases/');
  return html ? parseDigitalReleases(html) : [];
}

const expand = (ranges) => {
  const out = new Set();
  for (const r of ranges ?? []) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(r);
    if (m) for (let n = Number(m[1]); n <= Number(m[2] ?? m[1]); n++) out.add(n);
  }
  return out;
};

// Episodios ya emitidos (según TVMaze) que no están en tu listado, y el próximo con su fecha.
export async function newEpisodes(item, ref, fetcher, now = Date.now()) {
  let id = ref?.source === 'tvmaze' ? ref.id : null;
  if (!id) {
    const s = await req(fetcher, `https://api.tvmaze.com/singlesearch/shows?q=${q(item.title)}`);
    if (!s || !titleMatches(item, { title: s.name })) return null;
    id = s.id;
  }
  const show = await req(fetcher, `https://api.tvmaze.com/shows/${id}?embed%5B%5D=episodes&embed%5B%5D=nextepisode`);
  if (!show) return null;
  const owned = new Map();
  for (const s of item.seasons ?? []) {
    const n = s.number ?? (item.seasons.length === 1 ? 1 : null);
    if (n != null) owned.set(n, new Set([...(owned.get(n) ?? []), ...expand(s.ranges)]));
  }
  const fresh = (show._embedded?.episodes ?? []).filter((e) => e.number != null && Date.parse(e.airstamp ?? e.airdate) <= now
    && !(owned.get(e.season)?.has(e.number)));
  // Solo cuenta desde la última temporada que tienes (las anteriores que no tienes no son «nuevas»).
  const maxOwned = Math.max(0, ...owned.keys());
  const newOnes = fresh.filter((e) => e.season >= maxOwned);
  const nx = show._embedded?.nextepisode;
  return {
    tvmaze: show.id ?? id,
    running: show.status === 'Running',
    aired: (show._embedded?.episodes ?? []).filter((e) => e.number != null && Date.parse(e.airstamp ?? e.airdate) <= now).length,
    newCount: newOnes.length,
    newList: newOnes.slice(0, 6).map((e) => `T${e.season}E${e.number}`),
    next: nx ? { season: nx.season, number: nx.number, name: nx.name ?? '', date: nx.airdate ?? null } : null,
  };
}

// Películas de una saga (Wikidata) que no están en tu carpeta; las futuras salen como «próximamente».
export async function sagaMissing(sagaName, ownedItems, fetcher, now = Date.now()) {
  const s = await req(fetcher, `${W}action=wbsearchentities&search=${q(sagaName)}&language=es&uselang=es&type=item&limit=7&format=json&origin=*`);
  const saga = (s?.search ?? []).find((h) => /serie de pel[ií]culas|saga|franquicia|film series|trilog[ií]a|tetralog|colecci[oó]n de pel[ií]culas|universo cinematogr/i.test(h.description ?? ''));
  if (!saga) return Object.assign([], { found: false });
  const sparql = `SELECT ?f ?fLabel ?date ?imdb WHERE { { ?f wdt:P179 wd:${saga.id} } UNION { wd:${saga.id} wdt:P527 ?f } ?f wdt:P31/wdt:P279* wd:Q11424 . OPTIONAL { ?f wdt:P577 ?date } OPTIONAL { ?f wdt:P345 ?imdb } SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". } } LIMIT 120`;
  const j = await req(fetcher, `https://query.wikidata.org/sparql?format=json&query=${q(sparql)}`);
  const films = new Map();
  for (const b of j?.results?.bindings ?? []) {
    const id = b.f?.value;
    const date = b.date?.value?.slice(0, 10) ?? null;
    const prev = films.get(id);
    if (!prev || (date && (!prev.date || date < prev.date))) films.set(id, { title: b.fLabel?.value, date, imdb: b.imdb?.value ?? prev?.imdb ?? null });
  }
  return [...films.values()]
    .filter((f) => f.title && !/^Q\d+$/.test(f.title))
    .map((f) => ({ ...f, year: f.date ? Number(f.date.slice(0, 4)) : null, upcoming: !!f.date && Date.parse(f.date) > now }))
    .filter((f) => !ownedItems.some((o) => [o.title, o.altTitle].some((t) => sameTitle(t, f.title))
      || (f.year && o.year === f.year && titleMatches({ title: f.title, kind: 'movie' }, { title: o.title, alt: [o.altTitle].filter(Boolean) }))))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
    .map(({ date, ...f }) => ({ ...f, date }));
}


export { episodeRanges };

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
export const fmtDate = (d) => { const [y, m, dd] = String(d).split('-').map(Number); return `${dd} ${MES[m - 1]} ${y}`; };

// Una línea para la lista «Por descargar» y la ficha.
export function releaseText(r, now = Date.now()) {
  if (!r?.digital && !r?.theater) return '';
  const past = (d) => Date.parse(`${d}T23:59:59Z`) < now;
  if (r.digital && r.digitalConfirmed) return past(r.digital) ? `Ya disponible en digital desde ${fmtDate(r.digital)}` : `Digital el ${fmtDate(r.digital)} (confirmada)`;
  const parts = [];
  if (r.theater) parts.push(`${past(r.theater) ? 'Estrenada en cines' : 'En cines'} ${fmtDate(r.theater)}`);
  if (r.digital) parts.push(`digital ~${fmtDate(r.digital)} (estimada)`);
  return parts.join(' · ');
}
