// Carátulas desde fuentes sin llave: Jikan (anime), TVMaze (series, novelas), Wikipedia (películas).

export function coverSourceFor(item) {
  if (item.kind === 'series') return item.collection === 'animes' ? 'jikan' : 'tvmaze';
  if (item.kind === 'movie') return 'wikipedia';
  return null;
}

const rateLimited = () => Object.assign(new Error('429'), { status: 429 });
const getJson = async (fetcher, url, options) => {
  const r = await (options ? fetcher(url, options) : fetcher(url));
  if (r.status === 429) throw rateLimited();
  return r.ok ? r.json() : null;
};
const q = (s) => encodeURIComponent(s);
const wikiName = (s) => q(s.trim().replace(/[\s-]+/g, '_'));

const TMDB = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p/w500';

export const tmdbEligible = (item) =>
  ['marvel', 'dc', 'novelas'].includes(item.collection) && (item.kind === 'movie' || item.kind === 'series');

// Las claves v3 van en la URL; el "token de acceso" v4 (empieza por eyJ) va en la cabecera.
const tmdbGet = (fetcher, path, key) =>
  key.startsWith('eyJ')
    ? getJson(fetcher, TMDB + path, { headers: { Authorization: `Bearer ${key}` } })
    : getJson(fetcher, `${TMDB}${path}${path.includes('?') ? '&' : '?'}api_key=${q(key)}`);

export async function checkTmdbKey(key, fetcher) {
  try {
    const r = key.startsWith('eyJ')
      ? await fetcher(`${TMDB}/configuration`, { headers: { Authorization: `Bearer ${key}` } })
      : await fetcher(`${TMDB}/configuration?api_key=${q(key)}`);
    return r.ok;
  } catch { return null; }
}

async function tmdbResults(item, fetcher, key) {
  const kind = item.kind === 'movie' ? 'movie' : 'tv';
  const base = `/search/${kind}?query=${q(item.title)}`;
  if (kind === 'movie' && item.year) {
    const withYear = await tmdbGet(fetcher, `${base}&year=${item.year}`, key);
    if (withYear?.results?.some((r) => r.poster_path)) return withYear.results;
  }
  return (await tmdbGet(fetcher, base, key))?.results ?? [];
}

const WIKI = 'https://en.wikipedia.org/api/rest_v1/page/summary/';

export async function findCoverUrl(item, fetcher, { tmdbKey } = {}) {
  const source = coverSourceFor(item);
  if (!source) return null;
  if (tmdbKey && tmdbEligible(item)) {
    const hit = (await tmdbResults(item, fetcher, tmdbKey)).find((r) => r.poster_path);
    if (hit) return { url: TMDB_IMG + hit.poster_path, source: 'tmdb' };
  }
  if (source === 'jikan') {
    const j = await getJson(fetcher, `https://api.jikan.moe/v4/anime?q=${q(item.title)}&limit=5`);
    const url = j?.data?.[0]?.images?.jpg?.large_image_url;
    return url ? { url, source } : null;
  }
  if (source === 'tvmaze') {
    const j = await getJson(fetcher, `https://api.tvmaze.com/search/shows?q=${q(item.title)}`);
    const url = j?.[0]?.show?.image?.original;
    return url ? { url, source } : null;
  }
  const n = wikiName(item.title);
  const names = [item.year ? `${n}_(${item.year}_film)` : null, `${n}_(film)`, q(item.title.trim().replace(/\s+/g, '_'))].filter(Boolean);
  for (const name of names) {
    const j = await getJson(fetcher, WIKI + name);
    const url = j?.originalimage?.source;
    if (url) return { url, source };
  }
  return null;
}

// Varias coincidencias para que el usuario elija la correcta a mano.
export async function searchCandidates(item, fetcher, { tmdbKey } = {}) {
  const fromTmdb = tmdbKey && tmdbEligible(item)
    ? (await tmdbResults(item, fetcher, tmdbKey)).filter((r) => r.poster_path).slice(0, 8).map((r) => {
      const date = r.release_date ?? r.first_air_date;
      return { title: r.title ?? r.name, year: date ? Number(date.slice(0, 4)) : null, url: TMDB_IMG + r.poster_path, source: 'tmdb' };
    })
    : [];
  return [...fromTmdb, ...(await searchOther(item, fetcher))];
}

async function searchOther(item, fetcher) {
  const source = coverSourceFor(item) ?? 'tvmaze';
  if (source === 'jikan') {
    const j = await getJson(fetcher, `https://api.jikan.moe/v4/anime?q=${q(item.title)}&limit=8`);
    return (j?.data ?? [])
      .filter((d) => d.images?.jpg?.large_image_url)
      .map((d) => ({ title: d.title, year: d.aired?.prop?.from?.year ?? null, url: d.images.jpg.large_image_url, source }));
  }
  if (source === 'tvmaze') {
    const j = await getJson(fetcher, `https://api.tvmaze.com/search/shows?q=${q(item.title)}`);
    return (j ?? [])
      .filter((r) => r.show?.image?.original)
      .map((r) => ({ title: r.show.name, year: r.show.premiered ? Number(r.show.premiered.slice(0, 4)) : null, url: r.show.image.original, source }));
  }
  const j = await getJson(fetcher, `https://en.wikipedia.org/w/rest.php/v1/search/title?q=${q(item.title)}&limit=8`);
  return (j?.pages ?? [])
    .filter((p) => p.thumbnail?.url)
    .map((p) => ({ title: p.title, year: null, url: p.thumbnail.url.startsWith('//') ? `https:${p.thumbnail.url}` : p.thumbnail.url, source }));
}

export async function downloadImage(url, fetcher) {
  const r = await fetcher(url);
  if (!r.ok) throw new Error(`imagen ${r.status}`);
  return r.blob();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createCoverQueue({ fetcher, store, intervalMs = 1100, retryMs = 5000, onProgress = () => {}, getKey = () => null }) {
  const pending = [];
  let running = false, paused = false, done = 0, total = 0, waiters = [];

  async function once(item) {
    const found = await findCoverUrl(item, fetcher, { tmdbKey: getKey() });
    if (!found) return { blob: null, source: 'none' };
    return { blob: await downloadImage(found.url, fetcher), source: found.source };
  }

  async function process(item) {
    let cover;
    try {
      try { cover = await once(item); }
      catch (e) {
        if (e.status !== 429) throw e;
        await sleep(retryMs);
        cover = await once(item);
      }
    } catch { return false; } // sin red o 429 repetido: se intentará otra vez más adelante
    if ((await store.getCover(item.id))?.source === 'manual') return true;
    await store.setCover(item.id, cover);
    return true;
  }

  async function loop() {
    if (running) return;
    running = true;
    while (pending.length && !paused) {
      const item = pending.shift();
      await process(item);
      done++;
      onProgress({ done, total });
      if (pending.length && intervalMs) await sleep(intervalMs);
    }
    running = false;
    if (!pending.length) { waiters.forEach((w) => w()); waiters = []; }
  }

  return {
    enqueue(items) {
      (async () => {
        for (const it of items) {
          if (!coverSourceFor(it) || pending.some((p) => p.id === it.id)) continue;
          if (await store.getCover(it.id)) continue; // ya tiene carátula, 'none' o 'manual'
          pending.push(it);
          total++;
        }
        loop();
      })();
    },
    pause() { paused = true; },
    resume() { paused = false; loop(); },
    idle() {
      return new Promise((resolve) => {
        const check = () => (!running && !pending.length ? resolve() : setTimeout(check, 5));
        setTimeout(check, 5);
      });
    },
  };
}

// Estado de la carátula de un título, para la pantalla de Ajustes.
export function coverState(item, cover) {
  if (!coverSourceFor(item)) return 'generada';
  if (!cover) return 'pendiente';
  if (cover.source === 'none') return 'sin';
  return cover.source === 'manual' ? 'manual' : 'descargada';
}
