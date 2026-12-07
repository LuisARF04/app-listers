// «Estrenos del mes»: series y temporadas nuevas de las plataformas (TVMaze), películas que se estrenan
// este mes en plataformas o en cines (Wikidata) y estrenos digitales (DVDsReleaseDates).
// Solo estrenos de verdad: una película antigua que llega a una plataforma no cuenta.
import { req } from './covers.js';
import { fetchDigitalList } from './releases.js';

export const PLATFORMS = [
  { key: 'netflix', name: 'Netflix', names: ['netflix'] },
  { key: 'prime', name: 'Prime Video', names: ['prime video', 'amazon prime video', 'amazon', 'amazon studios', 'amazon mgm studios'] },
  { key: 'disney', name: 'Disney+', names: ['disney+', 'disney plus', 'star+'] },
  { key: 'hbo', name: 'HBO Max', names: ['hbo max', 'max', 'hbo'] },
  { key: 'apple', name: 'Apple TV+', names: ['apple tv+', 'apple tv', 'apple tv plus', 'apple original films'] },
  { key: 'paramount', name: 'Paramount+', names: ['paramount+', 'paramount plus'] },
  { key: 'crunchyroll', name: 'Crunchyroll', names: ['crunchyroll'] },
  { key: 'hulu', name: 'Hulu', names: ['hulu'] },
  { key: 'peacock', name: 'Peacock', names: ['peacock'] },
  { key: 'vix', name: 'ViX', names: ['vix', 'vix+'] },
  { key: 'movistar', name: 'Movistar Plus+', names: ['movistar plus+', 'movistar+', 'movistar plus'] },
  { key: 'mubi', name: 'MUBI', names: ['mubi'] },
];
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
            year: Number(String(s.premiered ?? '').slice(0, 4)) || null, anime: /anime/i.test((s.genres ?? []).join(' ')) || s.type === 'Animation',
          };
        }).filter((x) => x.title && x.platform);
        if (day < today) cache[url] = list;
      }
      for (const x of list) if (want.has(x.platform) && !out.has(x.key)) out.set(x.key, x);
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// Películas cuyo PRIMER estreno cae en este mes (Wikidata). Si la distribuye una plataforma va a «Plataformas»;
// si no, a «Cines» cuando es lo bastante conocida (artículos en varias Wikipedias).
export async function monthlyFilms(fetcher, platforms, now = Date.now(), { minLinks = 10 } = {}) {
  const { start, next } = monthRange(now);
  const S = `"${start}T00:00:00Z"^^xsd:dateTime`, E = `"${next}T00:00:00Z"^^xsd:dateTime`;
  const sparql = `SELECT ?f ?fLabel ?first ?imdb ?links (GROUP_CONCAT(DISTINCT ?dl; separator="|") AS ?dists) WHERE {
    ?f wdt:P31 wd:Q11424 ; wdt:P577 ?first ; wikibase:sitelinks ?links .
    FILTER(?first >= ${S} && ?first < ${E})
    FILTER NOT EXISTS { ?f wdt:P577 ?e . FILTER(?e < ${S}) }
    OPTIONAL { ?f wdt:P345 ?imdb }
    OPTIONAL { { ?f wdt:P750 ?d } UNION { ?f wdt:P449 ?d } ?d rdfs:label ?dl . FILTER(LANG(?dl) = "en") }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". ?f rdfs:label ?fLabel . }
  } GROUP BY ?f ?fLabel ?first ?imdb ?links LIMIT 800`;
  const j = await req(fetcher, `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`);
  const films = new Map();
  for (const b of j?.results?.bindings ?? []) {
    const id = b.f?.value;
    const date = b.first?.value?.slice(0, 10);
    const title = b.fLabel?.value;
    if (!id || !date || !title || /^Q\d+$/.test(title)) continue;
    const prev = films.get(id);
    const dists = (b.dists?.value ?? '').split('|').filter(Boolean);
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
    } else if (links >= minLinks) cinema.push({ ...film, platform: null });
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
