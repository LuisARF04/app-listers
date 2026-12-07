// Fechas de estreno (cines y digital), episodios nuevos de series en emisión y películas que faltan de una saga.
import { req, titleMatches, sagaFilms } from './covers.js';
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

export async function getText(fetcher, url) {
  const r = await fetcher(url);
  if (r.status === 404) return null;
  if (!r.ok) throw Object.assign(new Error(`http-${r.status}`), { status: r.status });
  return r.text();
}

// HTML → texto plano con marcas para enlaces (\u0001href\u0002 … \u0003) e imágenes (\u0004src\u0005):
// así da igual cómo anide etiquetas o qué comillas use la página.
export function markHtml(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<a\b[^>]*?\shref\s*=\s*["']?([^"'\s>]+)["']?[^>]*>/gi, '\u0001$1\u0002')
    .replace(/<\/a\s*>/gi, '\u0003')
    .replace(/<img\b[^>]*?\ssrc\s*=\s*["']?([^"'\s>]+)["']?[^>]*>/gi, '\u0004$1\u0005')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&#0?39;|&apos;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}
// Páginas de DVDsReleaseDates: encabezados con fecha («Tuesday December 1, 2026» o «Week of December 4, 2026»)
// y, debajo, los títulos enlazados a /movies/ID/nombre.
export function parseDvdPage(html) {
  const BASE = 'https://www.dvdsreleasedates.com';
  const abs = (u) => (u.startsWith('http') ? u : `${BASE}${u.startsWith('/') ? '' : '/'}${u}`);
  const text = markHtml(html);
  const out = [], posters = new Map();
  let date = null;
  const re = /(?:Week of|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})|\u0001([^\u0002]*\/movies\/\d+\/[^\u0002]*)\u0002([^\u0001\u0003]*)\u0003/g;
  for (const m of text.matchAll(re)) {
    if (m[1]) { const mi = monthIdx(m[1]); if (mi) date = iso(m[3], mi, m[2]); continue; }
    const url = abs(m[4]);
    const img = /\u0004([^\u0005]+)\u0005/.exec(m[5]);
    if (img && !posters.has(url)) posters.set(url, abs(img[1]));
    const title = m[5].replace(/\u0004[^\u0005]*\u0005/g, '').trim();
    if (!date || title.length < 2 || out.some((x) => x.url === url && x.date === date)) continue;
    out.push({ title, date, url });
  }
  return out.map((x) => ({ ...x, poster: posters.get(x.url) ?? null }));
}
export const parseDigitalReleases = (html) => parseDvdPage(html).map(({ poster, ...x }) => x);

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

// Si la página llega pero no se encuentra nada, es un error que se muestra (y no una lista vacía muda).
export function noneFound(html, what) {
  const t = /<title[^>]*>([^<]*)<\/title>/i.exec(String(html ?? ''))?.[1]?.trim();
  return new Error(html == null ? `${what}: la página no existe (404)` : `${what}: llegó la página (${Math.round(String(html).length / 1024)} KB${t ? `, «${t.slice(0, 60)}»` : ''}) pero no encontré estrenos`);
}
export async function fetchDigitalList(fetcher) {
  const html = await getText(fetcher, 'https://www.dvdsreleasedates.com/digital-releases/');
  const list = html ? parseDigitalReleases(html) : [];
  if (!list.length) throw noneFound(html, 'DVDsReleaseDates digital');
  return list;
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
  const { found, films } = await sagaFilms(sagaName, fetcher);
  if (!found) return Object.assign([], { found: false });
  return films
    .map((f) => ({ ...f, upcoming: !!f.date && Date.parse(f.date) > now }))
    .filter((f) => !ownedItems.some((o) => [o.title, o.altTitle].some((t) => sameTitle(t, f.title))
      || (f.year && o.year === f.year && titleMatches({ title: f.title, kind: 'movie' }, { title: o.title, alt: [o.altTitle].filter(Boolean) }))))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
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
