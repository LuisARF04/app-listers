// «Estrenos del mes»: series y temporadas nuevas de las plataformas (TVMaze), películas que se estrenan
// este mes en plataformas o en cines (Wikidata) y estrenos digitales (DVDsReleaseDates).
// Solo estrenos de verdad: una película antigua que llega a una plataforma no cuenta.
import { req } from './covers.js';
import { fetchDigitalList, getText } from './releases.js';

export const PLATFORMS = [
  { key: 'netflix', name: 'Netflix', names: ['netflix'], wd: ['Netflix'] },
  { key: 'prime', name: 'Prime Video', names: ['prime video', 'amazon prime video', 'amazon', 'amazon studios', 'amazon mgm studios'], wd: ['Amazon Prime Video', 'Prime Video'] },
  { key: 'disney', name: 'Disney+', names: ['disney+', 'disney plus', 'star+'], wd: ['Disney+'] },
  { key: 'hbo', name: 'HBO Max', names: ['hbo max', 'max', 'hbo'], wd: ['HBO Max', 'Max'] },
  { key: 'apple', name: 'Apple TV+', names: ['apple tv+', 'apple tv', 'apple tv plus', 'apple original films'], wd: ['Apple TV+', 'Apple TV'] },
  { key: 'paramount', name: 'Paramount+', names: ['paramount+', 'paramount plus'], wd: ['Paramount+'] },
  { key: 'crunchyroll', name: 'Crunchyroll', names: ['crunchyroll'], wd: ['Crunchyroll'] },
  { key: 'hulu', name: 'Hulu', names: ['hulu'], wd: ['Hulu'] },
  { key: 'peacock', name: 'Peacock', names: ['peacock'], wd: ['Peacock'] },
  { key: 'vix', name: 'ViX', names: ['vix', 'vix+'], wd: ['ViX'] },
  { key: 'movistar', name: 'Movistar Plus+', names: ['movistar plus+', 'movistar+', 'movistar plus'], wd: ['Movistar Plus+'] },
  { key: 'mubi', name: 'MUBI', names: ['mubi'], wd: ['Mubi', 'MUBI'] },
];
// Solo inglés, español y anime japonés (lo que interesa en Latinoamérica); fuera galas, deportes y noticias.
const LANGS_OK = /^(english|spanish)$/i;
export const langOk = (langs, isAnime) => {
  const list = (Array.isArray(langs) ? langs : String(langs ?? '').split('|')).map((l) => l.trim()).filter(Boolean);
  if (!list.length) return true;
  return list.some((l) => LANGS_OK.test(l) || (/^japanese$/i.test(l) && isAnime));
};
const SKIP_TYPES = /^(award show|sports|news|talk show|variety)$/i;
export const DEFAULT_PLATFORMS = ['netflix', 'prime', 'disney', 'hbo'];
const BY_NAME = new Map(PLATFORMS.flatMap((p) => p.names.map((n) => [n, p.key])));
export const platformOf = (name) => BY_NAME.get(String(name ?? '').trim().toLowerCase()) ?? null;
export const platformName = (key) => PLATFORMS.find((p) => p.key === key)?.name ?? key;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad = (n) => String(n).padStart(2, '0');
export function monthRange(now = Date.now()) {
  const d = new Date(now);
  const y = d.getFullYear(), m = d.getMonth();
  const count = new Date(y, m + 1, 0).getDate();
  const days = Array.from({ length: count }, (_, i) => `${y}-${pad(m + 1)}-${pad(i + 1)}`);
  const ny = m === 11 ? y + 1 : y, nm = m === 11 ? 1 : m + 2;
  return { key: `${y}-${pad(m + 1)}`, start: days[0], next: `${ny}-${pad(nm)}-01`, days, label: `${MESES[m]} de ${y}` };
}

// Series: el día que sale el episodio 1 de una temporada es un estreno (serie nueva si es la temporada 1).
// `cache` guarda los días ya pasados (no cambian) para no volver a pedirlos.
export async function monthlySeries(fetcher, platforms, now = Date.now(), cache = {}) {
  const { days } = monthRange(now);
  const today = new Date(now).toISOString().slice(0, 10);
  const want = new Set(platforms);
  const out = new Map();
  for (const day of days) {
    const urls = [`https://api.tvmaze.com/schedule/web?date=${day}`];
    if (want.has('hbo')) urls.push(`https://api.tvmaze.com/schedule?country=US&date=${day}`);
    for (const url of urls) {
      let list = cache[url];
      if (!list) {
        const eps = await req(fetcher, url);
        list = (Array.isArray(eps) ? eps : []).filter((e) => e.number === 1).map((e) => {
          const s = e._embedded?.show ?? e.show ?? {};
          return {
            key: `tvmaze:${s.id}:s${e.season}`, kind: 'series', title: s.name, season: e.season, date: e.airdate ?? day,
            platform: platformOf(s.webChannel?.name) ?? platformOf(s.network?.name), newShow: e.season === 1,
            poster: s.image?.medium ?? s.image?.original ?? null, imdb: s.externals?.imdb ?? null, tvmaze: s.id,
            year: Number(String(s.premiered ?? '').slice(0, 4)) || null, anime: /anime/i.test((s.genres ?? []).join(' ')) || (s.type === 'Animation' && s.language === 'Japanese'),
            language: s.language ?? null, type: s.type ?? null,
          };
        }).filter((x) => x.title && x.platform);
        if (day < today) cache[url] = list;
      }
      for (const x of list) {
        if (!want.has(x.platform) || out.has(x.key) || SKIP_TYPES.test(x.type ?? '') || !langOk(x.language ? [x.language] : [], x.anime)) continue;
        out.set(x.key, x);
      }
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// Películas cuyo PRIMER estreno cae en este mes (Wikidata). Si la distribuye una plataforma va a «Plataformas»;
// si no, a «Cines» cuando es lo bastante conocida (artículos en varias Wikipedias).
export async function monthlyFilms(fetcher, platforms, now = Date.now(), { minLinks = 10 } = {}) {
  const { start, next } = monthRange(now);
  const S = `"${start}T00:00:00Z"^^xsd:dateTime`, E = `"${next}T00:00:00Z"^^xsd:dateTime`;
  // Consulta ligera: se parte de las plataformas (por su nombre) y no de todas las películas, que daba 504.
  const names = PLATFORMS.filter((p) => platforms.includes(p.key)).flatMap((p) => p.wd ?? []).map((n) => `"${n}"@en`).join(' ');
  if (!names) return { platform: [], cinema: [] };
  const sparql = `SELECT ?f ?fLabel ?first ?imdb ?links (GROUP_CONCAT(DISTINCT ?dl; separator="|") AS ?dists) (GROUP_CONCAT(DISTINCT ?ll; separator="|") AS ?langs) (GROUP_CONCAT(DISTINCT ?gl; separator="|") AS ?genres) WHERE {
    VALUES ?dl { ${names} }
    ?d rdfs:label ?dl .
    { ?f wdt:P750 ?d } UNION { ?f wdt:P449 ?d }
    ?f wdt:P31 wd:Q11424 ; wdt:P577 ?first ; wikibase:sitelinks ?links .
    FILTER(?first >= ${S} && ?first < ${E})
    FILTER NOT EXISTS { ?f wdt:P577 ?e . FILTER(?e < ${S}) }
    OPTIONAL { ?f wdt:P345 ?imdb }
    OPTIONAL { ?f wdt:P364 ?l . ?l rdfs:label ?ll . FILTER(LANG(?ll) = "en") }
    OPTIONAL { ?f wdt:P136 ?g . ?g rdfs:label ?gl . FILTER(LANG(?gl) = "en") }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". ?f rdfs:label ?fLabel . }
  } GROUP BY ?f ?fLabel ?first ?imdb ?links LIMIT 400`;
  const j = await req(fetcher, `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`);
  const films = new Map();
  for (const b of j?.results?.bindings ?? []) {
    const id = b.f?.value;
    const date = b.first?.value?.slice(0, 10);
    const title = b.fLabel?.value;
    if (!id || !date || !title || /^Q\d+$/.test(title)) continue;
    const prev = films.get(id);
    const dists = (b.dists?.value ?? '').split('|').filter(Boolean);
    const langs = (b.langs?.value ?? '').split('|').filter(Boolean);
    const anime = /anime/i.test(b.genres?.value ?? '');
    if (!langOk(langs, anime)) continue;
    if (prev && prev.date <= date) { prev.dists = [...new Set([...prev.dists, ...dists])]; continue; }
    films.set(id, { key: b.imdb?.value ? `imdb:${b.imdb.value}` : `wd:${id.split('/').pop()}`, kind: 'movie', title, date, year: Number(date.slice(0, 4)),
      imdb: b.imdb?.value ?? null, links: Number(b.links?.value) || 0, dists: [...new Set([...(prev?.dists ?? []), ...dists])] });
  }
  const want = new Set(platforms);
  const platform = [], cinema = [];
  for (const f of films.values()) {
    const plats = f.dists.map(platformOf).filter(Boolean);
    const { dists, links, ...film } = f;
    if (plats.length) {
      const p = plats.find((x) => want.has(x));
      if (p) platform.push({ ...film, platform: p });
    }
  }
  const byDate = (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  return { platform: platform.sort(byDate), cinema: cinema.sort(byDate) };
}

// Estrenos digitales (compra/alquiler) de este mes según DVDsReleaseDates.
export async function monthlyDigital(fetcher, now = Date.now()) {
  const { start, next } = monthRange(now);
  return (await fetchDigitalList(fetcher)).filter((x) => x.date >= start && x.date < next)
    .map((x) => ({ key: `dvd:${x.url}`, kind: 'movie', title: x.title, date: x.date, year: Number(x.date.slice(0, 4)), platform: null, imdb: null }));
}

// Wikipedia en inglés: «List of American films of AAAA», tabla con el mes en letras sueltas y el día en negrita.
const MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTHS_EN = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
// Grandes estudios de EE. UU. (para «solo los grandes estrenos»).
const BIG_STUDIOS = /walt disney|disney|marvel studios|lucasfilm|pixar|20th century|warner bros|dc studios|new line|universal pictures|illumination|dreamworks animation|paramount pictures|paramount animation|columbia pictures|sony pictures|screen gems|tristar|lionsgate|legendary|amazon mgm|metro-goldwyn-mayer|skydance|focus features|blumhouse/i;
const monthFromCell = (line) => {
  const text = line.slice(line.lastIndexOf('|') + 1).replace(/<br\s*\/?>/gi, '').replace(/\{\{[^}]*\}\}/g, '').replace(/[^A-Za-z]/g, '').toUpperCase();
  if (!text) return -1;
  const full = MONTHS_EN.findIndex((m) => text.startsWith(m));
  return full >= 0 ? full : MON3.indexOf(text.slice(0, 3));
};
export function parseUsFilmList(wikitext, year) {
  const out = [];
  let month = null, day = null;
  for (const row of String(wikitext).split(/\n\|-/)) {
    for (const line of row.split('\n')) {
      if (!line.startsWith('!')) continue;
      const mi = monthFromCell(line);
      if (mi >= 0) { month = mi + 1; day = null; }
    }
    const d = /'''\s*(\d{1,2})\s*'''/.exec(row) ?? /^\|(?:[^|\n]*\|)?\s*(\d{1,2})\s*$/m.exec(row);
    if (d) day = Number(d[1]);
    const rest = row.replace(/'''\s*\d{1,2}\s*'''/g, '');
    let title = null, page = null, after = rest;
    const link = /''\[\[([^\]|]+)(?:\|([^\]]+))?\]\]''/.exec(rest);
    if (link) { page = link[1].trim(); title = (link[2] ?? link[1].replace(/\s*\([^)]*\)$/, '')).trim(); after = rest.slice(link.index + link[0].length); }
    else {
      const plain = /(?:^|\|)\s*''([^'\n[\]{}|]{2,})''/m.exec(rest);
      if (plain) { title = plain[1].trim(); after = rest.slice(plain.index + plain[0].length); }
    }
    if (title && month && day) out.push({ title, page, date: `${year}-${pad(month)}-${pad(day)}`, big: BIG_STUDIOS.test(after) });
  }
  return out;
}

export async function monthlyCinemaWiki(fetcher, now = Date.now(), { bigOnly = false } = {}) {
  const { start, next } = monthRange(now);
  const year = start.slice(0, 4);
  const j = await req(fetcher, `https://en.wikipedia.org/w/api.php?action=parse&page=List_of_American_films_of_${year}&prop=wikitext&format=json&formatversion=2&origin=*`);
  const text = typeof j?.parse?.wikitext === 'string' ? j.parse.wikitext : j?.parse?.wikitext?.['*'] ?? '';
  const films = parseUsFilmList(text, year).filter((x) => x.date >= start && x.date < next && (!bigOnly || x.big));
  // Nombre en español e ID de IMDb desde Wikidata, de 50 en 50.
  const byPage = new Map();
  const pages = [...new Set(films.map((x) => x.page).filter(Boolean))];
  for (let i = 0; i < pages.length; i += 50) {
    const e = await req(fetcher, `https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&titles=${encodeURIComponent(pages.slice(i, i + 50).join('|'))}&props=labels%7Cclaims%7Csitelinks&languages=es&sitefilter=enwiki&format=json&origin=*`);
    for (const ent of Object.values(e?.entities ?? {})) {
      const t = ent.sitelinks?.enwiki?.title;
      if (t) byPage.set(t, { es: ent.labels?.es?.value ?? null, imdb: ent.claims?.P345?.[0]?.mainsnak?.datavalue?.value ?? null });
    }
  }
  return films.map((x) => {
    const w = byPage.get(x.page) ?? {};
    const es = w.es && w.es !== x.title ? w.es : null;
    return { key: w.imdb ? `imdb:${w.imdb}` : `wp:${x.page ?? x.title}`, kind: 'movie', title: es ?? x.title, alt: es ? [x.title] : [], date: x.date, year: Number(year), imdb: w.imdb ?? null, platform: null, big: x.big };
  });
}

const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function mergeCinema(wiki, wd, platformFilms = []) {
  const keys = (x) => [x.imdb && `i:${x.imdb}`, ...[x.title, ...(x.alt ?? [])].map((t) => `t:${norm(t)}`)].filter(Boolean);
  const seen = new Set(platformFilms.flatMap(keys));
  const out = [];
  for (const x of [...wiki, ...wd]) {
    const k = keys(x);
    if (k.some((y) => seen.has(y))) continue;
    k.forEach((y) => seen.add(y));
    out.push(x);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// DVDsReleaseDates «New Movies AAAA»: estrenos en cines de EE. UU. por semana, con póster.
export function parseTheaterReleases(html) {
  const BASE = 'https://www.dvdsreleasedates.com';
  const abs = (u) => (u ? (u.startsWith('http') ? u : `${BASE}${u.startsWith('/') ? '' : '/'}${u}`) : null);
  const posters = new Map();
  for (const m of String(html).matchAll(/<a[^>]+href="([^"]*\/movies\/\d+\/[^"]+)"[^>]*>\s*<img[^>]+src="([^"]+)"/g)) posters.set(abs(m[1]), abs(m[2]));
  const out = [];
  let date = null;
  const re = /Week of\s+([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})|<a[^>]+href="([^"]*\/movies\/\d+\/[^"]+)"[^>]*>([^<]{2,160})<\/a>/g;
  for (const m of String(html).matchAll(re)) {
    if (m[1]) { const mi = MONTHS_EN.indexOf(m[1].toUpperCase()); if (mi >= 0) date = `${m[3]}-${pad(mi + 1)}-${pad(Number(m[2]))}`; continue; }
    const title = m[5].trim().replace(/&amp;/g, '&').replace(/&#0?39;/g, "'");
    const url = abs(m[4]);
    if (!date || !title || out.some((x) => x.url === url)) continue;
    out.push({ title, date, url, poster: posters.get(url) ?? null });
  }
  return out;
}
export async function monthlyCinemaDvd(fetcher, now = Date.now()) {
  const { start, next } = monthRange(now);
  const html = await getText(fetcher, `https://www.dvdsreleasedates.com/new-movies-${start.slice(0, 4)}/`);
  return (html ? parseTheaterReleases(html) : []).filter((x) => x.date >= start && x.date < next)
    .map((x) => ({ key: `dvd:${x.url}`, kind: 'movie', title: x.title, date: x.date, year: Number(x.date.slice(0, 4)), imdb: null, poster: x.poster, platform: null }));
}

// Cines: DVDsReleaseDates + Wikipedia; si Wikipedia dice que una película es de un estudio pequeño, se quita.
export function cinemaBigOnly(dvd, wikiAll, platformFilms = []) {
  const small = new Set(wikiAll.filter((x) => !x.big).flatMap((x) => [x.title, ...(x.alt ?? [])]).map(norm));
  const keepDvd = dvd.filter((x) => !small.has(norm(x.title)));
  return mergeCinema([...keepDvd, ...wikiAll.filter((x) => x.big)], [], platformFilms);
}
