import test from 'node:test';
import assert from 'node:assert/strict';
import {
  programSearchName, findSeasonCover, coverSourcesFor, coverSourceFor, findCoverUrl, searchCandidates, createCoverQueue,
  createThrottledFetcher, testSources, coverState,
} from '../www/js/covers.js';
import { createStore, memoryAdapter } from '../www/js/store.js';

const it = (collection, kind, title, year = null) => ({ id: `${collection}:${title}:${year ?? ''}`, collection, kind, title, year });
const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => `BLOB(${body})` });
function fake(routes) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push(url);
    f.opts.push(opts);
    const r = routes[url];
    if (typeof r === 'function') return r(opts);
    return r ?? res(null, 404);
  };
  f.calls = calls;
  f.opts = [];
  return f;
}
const WIKI = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const wikiHit = (src) => res({ originalimage: { source: src } });

test('coverSourcesFor lists the fallback chain per kind', () => {
  assert.deepEqual(coverSourcesFor(it('animes', 'series', 'A')), ['anilist', 'kitsu', 'shikimori', 'jikan', 'justwatch', 'wikipedia']);
  assert.deepEqual(coverSourcesFor(it('marvel', 'series', 'A')), ['tvmaze', 'imdb', 'justwatch', 'wikipedia', 'wikipedia-es']);
  assert.deepEqual(coverSourcesFor(it('novelas', 'series', 'A')), ['ecured', 'wikipedia-es', 'tvmaze', 'imdb', 'justwatch', 'wikipedia']);
  assert.deepEqual(coverSourcesFor(it('dc', 'movie', 'A')), ['imdb', 'justwatch', 'wikipedia', 'wikipedia-es']);
  assert.deepEqual(coverSourcesFor(it('peliculas', 'movie', 'A')), ['imdb', 'justwatch', 'wikipedia', 'wikipedia-es']);
  assert.deepEqual(coverSourcesFor(it('series', 'series', 'A')), ['tvmaze', 'imdb', 'justwatch', 'wikipedia', 'wikipedia-es']);
  assert.deepEqual(coverSourcesFor(it('juegos', 'game', 'A')), ['wikipedia', 'imdb', 'wikipedia-es']);
  assert.deepEqual(coverSourcesFor(it('programas', 'program', 'A')), ['wikidata']);
  assert.deepEqual(coverSourcesFor(it('juegos', 'tool', 'A')), []);
  assert.equal(coverSourceFor(it('animes', 'series', 'A')), 'anilist');
  assert.equal(coverSourceFor(it('juegos', 'tool', 'A')), null);
});

test('AniList: POST GraphQL, extraLarge cover', async () => {
  const f = fake({ 'https://graphql.anilist.co': res({ data: { Page: { media: [{ title: { romaji: 'Black Clover', english: null }, startDate: { year: 2017 }, coverImage: { extraLarge: 'X', large: 'L' } }] } } }) });
  const got = await findCoverUrl(it('animes', 'series', 'Black Clover'), f);
  assert.deepEqual(got, { url: 'X', source: 'anilist' });
  assert.equal(f.opts[0].method, 'POST');
  assert.equal(JSON.parse(f.opts[0].body).variables.s, 'Black Clover');
});

test('Kitsu: poster large, falls to it when AniList has nothing', async () => {
  const f = fake({
    'https://graphql.anilist.co': res({ data: { Page: { media: [] } } }),
    'https://kitsu.io/api/edge/anime?filter[text]=Naruto&page[limit]=5': res({ data: [{ attributes: { canonicalTitle: 'Naruto', startDate: '2002-10-03', posterImage: { large: 'K' } } }] }),
  });
  assert.deepEqual(await findCoverUrl(it('animes', 'series', 'Naruto'), f), { url: 'K', source: 'kitsu' });
});

test('Jikan still works as third option', async () => {
  const f = fake({
    'https://graphql.anilist.co': res({ data: { Page: { media: [] } } }),
    'https://kitsu.io/api/edge/anime?filter[text]=Naruto&page[limit]=5': res({ data: [] }),
    'https://api.jikan.moe/v4/anime?q=Naruto&limit=5': res({ data: [{ title: 'Naruto', aired: { prop: { from: { year: 2002 } } }, images: { jpg: { large_image_url: 'J' } } }] }),
  });
  assert.deepEqual(await findCoverUrl(it('animes', 'series', 'Naruto'), f), { url: 'J', source: 'jikan' });
});

test('TVMaze first for series', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { name: 'Loki', premiered: '2021-06-09', image: { original: 'U2' } } }]) });
  assert.deepEqual(await findCoverUrl(it('marvel', 'series', 'Loki'), f), { url: 'U2', source: 'tvmaze' });
});





test('Wikipedia movie tries titles in order and stops at the first hit', async () => {
  const f = fake({
    'https://itunes.apple.com/search?term=Iron-Man&media=movie&entity=movie&limit=5': res({ results: [] }),
    [WIKI + 'Iron_Man_(film)']: wikiHit('U3'),
  });
  assert.deepEqual(await findCoverUrl(it('marvel', 'movie', 'Iron-Man', 2008), f), { url: 'U3', source: 'wikipedia' });
  assert.deepEqual(f.calls.slice(2), [WIKI + 'Iron_Man_(2008_film)', WIKI + 'Iron_Man_(film)']);
});

test('Wikipedia game uses the video game article', async () => {
  const f = fake({ [WIKI + 'Balatro_(video_game)']: wikiHit('G') });
  assert.deepEqual(await findCoverUrl(it('juegos', 'game', 'Balatro'), f), { url: 'G', source: 'wikipedia' });
});

test('Wikipedia falls back to a title search when the direct names miss', async () => {
  const f = fake({
    'https://en.wikipedia.org/w/rest.php/v1/search/title?q=Zed%20video%20game&limit=3': res({ pages: [{ key: 'Zed_(game)' }] }),
    [WIKI + 'Zed_(game)']: wikiHit('Z'),
  });
  assert.equal((await findCoverUrl(it('juegos', 'game', 'Zed'), f)).url, 'Z');
});

test('a source that fails with an error is skipped; the next one answers and onResult reports both', async () => {
  const f = fake({
    'https://api.tvmaze.com/search/shows?q=Loki': () => { throw new Error('net'); },
    'https://apis.justwatch.com/graphql': res({ data: { popularTitles: { edges: [{ node: { content: { title: 'Loki', originalReleaseYear: null, posterUrl: '/poster/9/s718/loki.jpg' } } }] } } }),
  });
  const seen = [];
  const got = await findCoverUrl(it('marvel', 'series', 'Loki'), f, { onResult: (n, s) => seen.push([n, s]) });
  assert.equal(got.source, 'justwatch');
  assert.deepEqual(seen, [['tvmaze', 'error'], ['imdb', 'empty'], ['justwatch', 'ok']]);
});

test('an HTTP 403 counts as a failing source, not as "nothing found"', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=A': res(null, 403), 'https://itunes.apple.com/search?term=A&media=tvShow&entity=tvSeason&limit=5': res({ results: [] }), [WIKI + 'A_(TV_series)']: res(null, 404), [WIKI + 'A']: res(null, 404) });
  const seen = [];
  assert.equal(await findCoverUrl(it('dc', 'series', 'A'), f, { onResult: (n, s) => seen.push([n, s]) }), null);
  assert.equal(seen[0][1], 'error');
});

test('every source failing throws sin-fuentes; skip() leaves a source untouched', async () => {
  const boom = async () => { throw new Error('offline'); };
  await assert.rejects(findCoverUrl(it('marvel', 'series', 'A'), boom), /sin-fuentes/);
  const f = fake({ 'https://itunes.apple.com/search?term=Loki&media=tvShow&entity=tvSeason&limit=5': res({ results: [{ collectionName: 'Loki', artworkUrl100: 'https://i/100x100bb.jpg' }] }) });
  await findCoverUrl(it('marvel', 'series', 'Loki'), f, { skip: (n) => n === 'tvmaze' });
  assert.ok(!f.calls.some((u) => u.includes('tvmaze')));
});

test('tools never call the network', async () => {
  const f = fake({});
  assert.equal(await findCoverUrl(it('juegos', 'tool', 'NX'), f), null);
  assert.equal(f.calls.length, 0);
});

test('searchCandidates merges the matches of every source', async () => {
  const f = fake({
    'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { name: 'Loki', premiered: '2021-06-09', image: { original: 'A' } } }]),
    'https://apis.justwatch.com/graphql': res({ data: { popularTitles: { edges: [{ node: { content: { title: 'Loki', originalReleaseYear: 2021, posterUrl: '/poster/9/s718/loki.jpg' } } }] } } }),
  });
  const c = await searchCandidates(it('marvel', 'series', 'Loki'), f);
  assert.deepEqual(c.map((x) => x.source), ['tvmaze', 'justwatch']);
  assert.deepEqual(c[0], { title: 'Loki', year: 2021, url: 'A', source: 'tvmaze' });
});

test('createThrottledFetcher spaces requests to the same host only', async () => {
  const stamps = [];
  const base = async (url) => { stamps.push([url, Date.now()]); return res({}); };
  const f = createThrottledFetcher(base, { 'slow.test': 60 });
  await Promise.all([f('https://slow.test/1'), f('https://slow.test/2'), f('https://fast.test/1')]);
  const t = Object.fromEntries(stamps.map(([u, ms]) => [u, ms]));
  assert.ok(t['https://slow.test/2'] - t['https://slow.test/1'] >= 55);
  assert.ok(Math.abs(t['https://fast.test/1'] - t['https://slow.test/1']) < 40);
});

test('testSources reports each source as ok or failing', async () => {
  const f = fake({
    'https://api.tvmaze.com/search/shows?q=Loki': res([]),
    'https://kitsu.io/api/edge/anime?filter[text]=Naruto&page[limit]=5': res(null, 403),
  });
  const out = await testSources(f);
  const by = Object.fromEntries(out.map((r) => [r.source, r.ok]));
  assert.equal(by.tvmaze, true);
  assert.equal(by.kitsu, false);
  assert.deepEqual(out.map((r) => r.source), ['anilist', 'kitsu', 'jikan', 'shikimori', 'imdb', 'wikidata', 'ecured', 'justwatch', 'tvmaze', 'wikipedia', 'wikipedia-es']);
});

const opts = (fetcher, store, extra = {}) => ({ fetcher, store, intervalMs: 0, retryMs: 0, imageLoader: async (u) => `BLOB(${u})`, ...extra });
const tvmazeHit = (name) => ({ [`https://api.tvmaze.com/search/shows?q=${name}`]: res([{ show: { name, image: { original: `U-${name}` } } }]) });

test('queue stores the cover, records "none", and reports each stored cover', async () => {
  const store = createStore(memoryAdapter());
  const f = fake({ ...tvmazeHit('Loki'),
    'https://api.tvmaze.com/search/shows?q=Nada': res([]),
    'https://itunes.apple.com/search?term=Nada&media=tvShow&entity=tvSeason&limit=5': res({ results: [] }),
    [WIKI + 'Nada_(TV_series)']: res(null, 404), [WIKI + 'Nada']: res(null, 404),
    'https://en.wikipedia.org/w/rest.php/v1/search/title?q=Nada&limit=3': res({ pages: [] }),
  });
  const stored = [];
  const q = createCoverQueue(opts(f, store, { onStored: (item, c) => stored.push([item.title, c.source]) }));
  q.enqueue([it('marvel', 'series', 'Loki'), it('marvel', 'series', 'Nada')]);
  await q.idle();
  assert.deepEqual(await store.getCover('marvel:Loki:'), { blob: 'BLOB(U-Loki)', source: 'tvmaze' });
  assert.deepEqual(await store.getCover('marvel:Nada:'), { blob: null, source: 'none' });
  assert.deepEqual(stored, [['Loki', 'tvmaze']]);
});

test('queue never overwrites a manual cover and does not ask for it', async () => {
  const store = createStore(memoryAdapter());
  await store.setCover('marvel:Loki:', { blob: 'MINE', source: 'manual' });
  const f = fake({});
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('marvel', 'series', 'Loki')]);
  await q.idle();
  assert.equal(f.calls.length, 0);
  assert.equal((await store.getCover('marvel:Loki:')).blob, 'MINE');
});

test('queue skips titles marked none', async () => {
  const store = createStore(memoryAdapter());
  await store.setCover('marvel:Nada:', { blob: null, source: 'none' });
  const f = fake({});
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('marvel', 'series', 'Nada')]);
  await q.idle();
  assert.equal(f.calls.length, 0);
});

test('a 429 waits and retries once; a second 429 leaves the title unmarked', async () => {
  const store = createStore(memoryAdapter());
  let n = 0;
  const f = fake({
    'https://graphql.anilist.co': () => (++n === 1 ? res(null, 429) : res({ data: { Page: { media: [{ title: { romaji: 'Naruto' }, coverImage: { large: 'U' } }] } } })),
  });
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('animes', 'series', 'Naruto')]);
  await q.idle();
  assert.equal(n, 2);
  assert.equal((await store.getCover('animes:Naruto:')).source, 'anilist');

  const g = fake({ 'https://graphql.anilist.co': () => res(null, 429) });
  const q2 = createCoverQueue(opts(g, store));
  q2.enqueue([it('animes', 'series', 'Bleach')]);
  await q2.idle();
  assert.equal(await store.getCover('animes:Bleach:'), null);
});

test('a bad image (loader throws) leaves the title unmarked and stores nothing', async () => {
  const store = createStore(memoryAdapter());
  const f = fake(tvmazeHit('Loki'));
  const q = createCoverQueue(opts(f, store, { imageLoader: async () => { throw new Error('imagen-corrupta'); } }));
  q.enqueue([it('marvel', 'series', 'Loki')]);
  await q.idle();
  assert.equal(await store.getCover('marvel:Loki:'), null);
});

test('all sources failing (offline) stores nothing so it is retried later', async () => {
  const store = createStore(memoryAdapter());
  const q = createCoverQueue(opts(async () => { throw new Error('offline'); }, store));
  q.enqueue([it('marvel', 'series', 'Loki')]);
  await q.idle();
  assert.equal(await store.getCover('marvel:Loki:'), null);
});

test('onSource receives every source result; failing sources get skipped after 3 errors in a row', async () => {
  const store = createStore(memoryAdapter());
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=A': res(null, 403), 'https://api.tvmaze.com/search/shows?q=B': res(null, 403), 'https://api.tvmaze.com/search/shows?q=C': res(null, 403), 'https://api.tvmaze.com/search/shows?q=D': res(null, 403) });
  const seen = [];
  const q = createCoverQueue(opts(f, store, { onSource: (n, s) => seen.push([n, s]) }));
  q.enqueue(['A', 'B', 'C', 'D'].map((t) => it('marvel', 'series', t)));
  await q.idle();
  assert.equal(f.calls.filter((u) => u.includes('tvmaze')).length, 3, 'tvmaze is no longer asked after 3 errors');
  assert.ok(seen.some(([n, s]) => n === 'tvmaze' && s === 'error'));
});

test('concurrency processes several titles at once and still finishes them all', async () => {
  const store = createStore(memoryAdapter());
  const routes = {};
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  for (const n of names) Object.assign(routes, tvmazeHit(n));
  let live = 0, peak = 0;
  const f = async (url, o) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 15)); live--; return routes[url] ?? res([]); };
  const q = createCoverQueue(opts(f, store, { concurrency: 3 }));
  q.enqueue(names.map((n) => it('marvel', 'series', n)));
  await q.idle();
  assert.ok(peak >= 2 && peak <= 3, `peak ${peak}`);
  for (const n of names) assert.equal((await store.getCover(`marvel:${n}:`)).source, 'tvmaze');
});

test('onProgress reports done/total and tools are not queued', async () => {
  const store = createStore(memoryAdapter());
  const seen = [];
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=A': res([]), 'https://itunes.apple.com/search?term=A&media=tvShow&entity=tvSeason&limit=5': res({ results: [] }) });
  const q = createCoverQueue({ ...opts(f, store), onProgress: (p) => seen.push(p) });
  q.enqueue([it('dc', 'series', 'A'), it('juegos', 'tool', 'NX')]);
  await q.idle();
  assert.deepEqual(seen.at(-1), { done: 1, total: 1 });
});

test('coverState tells downloaded, manual, none, pending and generated apart', () => {
  const series = it('animes', 'series', 'A');
  assert.equal(coverState(series, { blob: 'B', source: 'jikan' }), 'descargada');
  assert.equal(coverState(series, { blob: 'B', source: 'manual' }), 'manual');
  assert.equal(coverState(series, { blob: null, source: 'none' }), 'sin');
  assert.equal(coverState(series, null), 'pendiente');
  assert.equal(coverState(it('juegos', 'tool', 'G'), null), 'generada');
  assert.equal(coverState(it('juegos', 'game', 'G'), null), 'pendiente');
});

const WIKI_ES = 'https://es.wikipedia.org/api/rest_v1/page/summary/';

test('novelas cubanas: Wikipedia en español primero, con el nombre de telenovela cubana', async () => {
  const f = fake({ [WIKI_ES + 'Tierra_Brava_(telenovela_cubana)']: wikiHit('ES1') });
  assert.deepEqual(await findCoverUrl(it('novelas', 'series', 'Tierra Brava'), f), { url: 'ES1', source: 'wikipedia-es' });
  assert.equal(f.calls[1], WIKI_ES + 'Tierra_Brava_(telenovela_cubana)', 'tras EcuRed');
});

test('foto de temporada: TVMaze entrega la imagen de cada temporada en una sola petición', async () => {
  const f = fake({ 'https://api.tvmaze.com/singlesearch/shows?q=Loki&embed=seasons': res({ _embedded: { seasons: [
    { number: 1, image: { original: 'S1' } }, { number: 2, image: { original: 'S2' } }] } }) });
  assert.deepEqual(await findSeasonCover(it('marvel', 'series', 'Loki'), 2, f), { url: 'S2', source: 'tvmaze' });
});



test('la cola guarda la foto de cada temporada bajo id#sN y no cuenta en el progreso', async () => {
  const store = createStore(memoryAdapter());
  const f = fake({ ...tvmazeHit('Loki'), 'https://api.tvmaze.com/singlesearch/shows?q=Loki&embed=seasons': res({ _embedded: { seasons: [
    { number: 1, image: { original: 'S1' } }, { number: 2, image: { original: 'S2' } }] } }) });
  const stored = [];
  const progress = [];
  const q = createCoverQueue(opts(f, store, { onStored: (i) => stored.push(i.id), onProgress: (p) => progress.push(p.total) }));
  q.enqueue([{ ...it('marvel', 'series', 'Loki'), seasons: [{ number: 1 }, { number: 2 }] }]);
  await q.idle();
  assert.equal((await store.getCover('marvel:Loki:#s2')).blob, 'BLOB(S2)');
  assert.equal((await store.getCover('marvel:Loki:#s1')).blob, 'BLOB(S1)');
  assert.ok(stored.includes('marvel:Loki:#s1'));
  assert.deepEqual([...new Set(progress)], [1]);
});

test('enqueue con first:true pasa los títulos al frente de la cola', async () => {
  const store = createStore(memoryAdapter());
  const routes = {};
  for (const n of ['A', 'B', 'C']) Object.assign(routes, tvmazeHit(n));
  const order = [];
  const q = createCoverQueue(opts(fake(routes), store, { onStored: (i) => order.push(i.title) }));
  q.pause();
  q.enqueue(['A', 'B', 'C'].map((n) => it('marvel', 'series', n)));
  await new Promise((r) => setTimeout(r, 20));
  q.enqueue([it('marvel', 'series', 'C')], { first: true });
  await new Promise((r) => setTimeout(r, 20));
  q.resume();
  await q.idle();
  assert.deepEqual(order, ['C', 'A', 'B']);
});

test('Shikimori: imagen original con dominio completo', async () => {
  const f = fake({
    'https://graphql.anilist.co': res({ data: { Page: { media: [] } } }),
    'https://kitsu.io/api/edge/anime?filter[text]=Naruto&page[limit]=5': res({ data: [] }),
    'https://shikimori.one/api/animes?search=Naruto&limit=5': res([{ name: 'Naruto', aired_on: '2002-10-03', image: { original: '/system/animes/original/20.jpg' } }]),
  });
  assert.deepEqual(await findCoverUrl(it('animes', 'series', 'Naruto'), f), { url: 'https://shikimori.one/system/animes/original/20.jpg', source: 'shikimori' });
});

test('IMDb: película filtra por tipo y prefiere el año; imagen reducida a 500px', async () => {
  const f = fake({ 'https://v3.sg.media-imdb.com/suggestion/x/Iron-Man%202008.json': res({ d: [
    { l: 'Iron Man', y: 2008, qid: 'tvSeries', i: { imageUrl: 'https://m.media-amazon.com/images/M/S._V1_.jpg' } },
    { l: 'Iron Man 2', y: 2010, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/B._V1_.jpg' } },
    { l: 'Iron Man', y: 2008, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/A._V1_.jpg' } }] }) });
  assert.deepEqual(await findCoverUrl(it('marvel', 'movie', 'Iron-Man', 2008), f),
    { url: 'https://m.media-amazon.com/images/M/A._V1_QL80_UX500_.jpg', source: 'imdb' });
});

test('año: una película de otro año no se acepta y se pasa a la siguiente fuente', async () => {
  const f = fake({
    'https://v3.sg.media-imdb.com/suggestion/x/Dune%202021.json': res({ d: [{ l: 'Dune', y: 1984, qid: 'movie', i: { imageUrl: 'https://m/OLD._V1_.jpg' } }] }),
    'https://apis.justwatch.com/graphql': res({ data: { popularTitles: { edges: [{ node: { content: { title: 'Dune', originalReleaseYear: 2021, posterUrl: '/poster/2/s718/dune.jpg' } } }] } } }),
  });
  assert.deepEqual(await findCoverUrl(it('dc', 'movie', 'Dune', 2021), f), { url: 'https://images.justwatch.com/poster/2/s718/dune.jpg', source: 'justwatch' });
});

test('año: una temporada posterior acepta la serie que empezó antes, no una que empezó después', async () => {
  const ok = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { name: 'Loki', premiered: '2021-06-09', image: { original: 'L' } } }]) });
  const loki2 = { ...it('marvel', 'series', 'Loki', 2023), seasons: [{ number: 2 }] };
  assert.equal((await findCoverUrl(loki2, ok)).url, 'L');
  const bad = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { name: 'Loki', premiered: '2030-01-01', image: { original: 'X' } } }]) });
  assert.equal((await findCoverUrl(loki2, bad))?.url ?? null, null);
});

test('título: un resultado con otro nombre no se acepta', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Arrow': res([{ show: { name: 'Broken Arrow Ranch', image: { original: 'B' } } }, { show: { name: 'Arrow', image: { original: 'A' } } }]) });
  assert.equal((await findCoverUrl(it('dc', 'series', 'Arrow'), f)).url, 'A');
});

test('Wikipedia se identifica con Api-User-Agent (sin eso Wikimedia rechaza)', async () => {
  const f = fake({ [WIKI + 'Hades_(video_game)']: wikiHit('W') });
  await findCoverUrl(it('juegos', 'game', 'Hades'), f);
  assert.equal(f.calls[0], WIKI + 'Hades_(video_game)');
  assert.match(f.opts[0]?.headers?.['Api-User-Agent'] ?? '', /Lister/);
});

test('IMDb también sirve para juegos (videoGame)', async () => {
  const f = fake({ 'https://v3.sg.media-imdb.com/suggestion/x/Hades%202020.json': res({ d: [{ l: 'Hades', y: 2020, qid: 'videoGame', i: { imageUrl: 'https://m/H._V1_.jpg' } }] }) });
  assert.equal((await findCoverUrl(it('juegos', 'game', 'Hades', 2020), f)).source, 'imdb');
});

test('programSearchName limpia instaladores, versiones y arquitecturas', () => {
  assert.equal(programSearchName('Firefox Setup 138.0.1'), 'Firefox');
  assert.equal(programSearchName('Git-2.51.0-64-bit'), 'Git');
  assert.equal(programSearchName('GitHubDesktopSetup-x64'), 'GitHub Desktop');
  assert.equal(programSearchName('node-v24.16.0-x64'), 'Node.js');
  assert.equal(programSearchName('python-3.14.5-amd64'), 'Python');
  assert.equal(programSearchName('VS Code Setup 1.109.0'), 'Visual Studio Code');
  assert.equal(programSearchName('IDM 6.43.2'), 'Internet Download Manager');
  assert.equal(programSearchName('PotPlayerSetup64'), 'PotPlayer');
  assert.equal(programSearchName('MSIAfterburnerSetup465'), 'MSI Afterburner');
  assert.equal(programSearchName('Telegram Desktop'), 'Telegram');
});

test('Wikidata: icono o logo del programa desde Commons, tamaño 256', async () => {
  const W = 'https://www.wikidata.org/w/api.php?';
  const f = fake({
    [W + 'action=wbsearchentities&search=Firefox&language=en&limit=5&format=json&origin=*']: res({ search: [{ id: 'Q698', label: 'Firefox' }] }),
    [W + 'action=wbgetentities&ids=Q698&props=claims&format=json&origin=*']: res({ entities: { Q698: { claims: { P154: [{ mainsnak: { datavalue: { value: 'Firefox logo, 2019.svg' } } }] } } } }),
  });
  assert.deepEqual(await findCoverUrl(it('programas', 'program', 'Firefox Setup 138.0.1'), f),
    { url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Firefox_logo%2C_2019.svg?width=256', source: 'wikidata', ref: 'Q698' });
});

test('EcuRed: busca la telenovela y toma su imagen', async () => {
  const E = 'https://www.ecured.cu/api.php?';
  const f = fake({
    [E + 'action=query&list=search&srsearch=Los%20Hijos%20de%20Pandora&srlimit=3&format=json&origin=*']: res({ query: { search: [{ title: 'Los Hijos de Pandora' }] } }),
    [E + 'action=query&titles=Los%20Hijos%20de%20Pandora&prop=pageimages%7Cimages&piprop=original&format=json&origin=*']: res({ query: { pages: { 1: { title: 'Los Hijos de Pandora', images: [{ title: 'Archivo:Cubavision logo.png' }, { title: 'Archivo:Loshijosdepandora.jpg' }] } } } }),
  });
  assert.deepEqual(await findCoverUrl(it('novelas', 'series', 'Los Hijos de Pandora', 2022), f),
    { url: 'https://www.ecured.cu/Especial:FilePath/Loshijosdepandora.jpg', source: 'ecured' });
});

test('año estricto en series de una sola temporada (otra novela homónima de otro año no vale)', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Los%20Hijos%20de%20Pandora': res([{ show: { name: 'Los hijos de Pandora', premiered: '1998-01-01', image: { original: 'VIEJA' } } }]) });
  const got = await findCoverUrl(it('novelas', 'series', 'Los Hijos de Pandora', 2022), f);
  assert.notEqual(got?.url, 'VIEJA');
});

test('la carátula guarda la referencia del resultado (para que la ficha salga del mismo título)', async () => {
  const store = createStore(memoryAdapter());
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { id: 42, name: 'Loki', image: { original: 'U' } } }]) });
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('marvel', 'series', 'Loki')]);
  await q.idle();
  assert.equal((await store.getCover('marvel:Loki:')).ref, 42);
});

test('si no hay resultado con el nombre de la carpeta, prueba con el nombre del archivo', async () => {
  const f = fake({ 'https://v3.sg.media-imdb.com/suggestion/x/The%20Incredible%20Hulk%202008.json': res({ d: [{ l: 'The Incredible Hulk', y: 2008, qid: 'movie', i: { imageUrl: 'https://m/H._V1_.jpg' } }] }) });
  const hulk = { ...it('marvel', 'movie', 'Hulk', 2008), altTitle: 'The Incredible Hulk' };
  assert.equal((await findCoverUrl(hulk, f)).url, 'https://m/H._V1_QL80_UX500_.jpg');
  const c = await searchCandidates(hulk, f);
  assert.equal(c[0].title, 'The Incredible Hulk');
});

const JW = 'https://apis.justwatch.com/graphql';
test('JustWatch: póster con su año y el tipo correcto (película o serie)', async () => {
  const f = fake({ [JW]: (o) => {
    const v = JSON.parse(o.body).variables;
    assert.equal(v.filter.searchQuery, 'Coco');
    assert.deepEqual(v.filter.objectTypes, ['MOVIE']);
    return res({ data: { popularTitles: { edges: [
      { node: { objectType: 'MOVIE', content: { title: 'Coco', originalReleaseYear: 2017, posterUrl: '/poster/1/s718/coco.jpg' } } }] } } });
  } });
  const c = await searchCandidates(it('peliculas', 'movie', 'Coco', 2017), f);
  assert.deepEqual(c.find((x) => x.source === 'justwatch'), { title: 'Coco', year: 2017, url: 'https://images.justwatch.com/poster/1/s718/coco.jpg', source: 'justwatch' });
});

test('Wikipedia: el año de los resultados sale de su descripción', async () => {
  const f = fake({ [WIKI + 'Iron_Man_(2008_film)']: res({ title: 'Iron Man (2008 film)', description: '2008 film by Jon Favreau', originalimage: { source: 'W' } }) });
  const c = await searchCandidates(it('marvel', 'movie', 'Iron-Man', 2008), f);
  assert.equal(c.find((x) => x.source === 'wikipedia').year, 2008);
});

test('carpeta de arriba: si no encuentra nada, prueba con el nombre de la carpeta junto al título', async () => {
  const f = fake({ 'https://v3.sg.media-imdb.com/suggestion/x/Logan%20X-Men%202017.json': res({ d: [{ l: 'Logan', y: 2017, qid: 'movie', i: { imageUrl: 'https://m/L._V1_.jpg' } }] }) });
  const logan = { ...it('marvel', 'movie', 'Logan', 2017), path: ["Marvel's X-Men"] };
  assert.equal((await findCoverUrl(logan, f)).url, 'https://m/L._V1_QL80_UX500_.jpg');
});

test('folderHint: quita palabras genéricas y lo que ya dice el título', async () => {
  const { folderHint } = await import('../www/js/covers.js');
  assert.equal(folderHint({ title: 'Logan', path: ["Marvel's X-Men"] }), 'X-Men');
  assert.equal(folderHint({ title: 'Batman Begins', path: ['Sagas', 'Batman: The Dark Night'] }), 'The Dark Night');
  assert.equal(folderHint({ title: 'Coco', path: ['Películas 1955-2025'] }), null);
  assert.equal(folderHint({ title: 'Thor', collection: 'marvel', path: ["Marvel's Cinematic Universe"] }), 'Marvel');
});

test('la cola deja de preguntar a un motor que nunca acierta', async () => {
  const store = createStore(memoryAdapter());
  const calls = { imdb: 0 };
  const routes = {};
  const items = Array.from({ length: 12 }, (_, i) => it('peliculas', 'movie', `P${i}`));
  const f = async (url, o) => {
    if (url.includes('imdb')) { calls.imdb++; return res({ d: [] }); }
    return res(null, 404);
  };
  const q = createCoverQueue(opts(f, store));
  q.enqueue(items);
  await q.idle();
  assert.ok(calls.imdb <= 9, `IMDb se dejó de usar tras varios fallos seguidos (${calls.imdb})`);
});

test('candidatos sin año en la fuente lo toman del título si lo trae', async () => {
  const f = fake({ [WIKI + 'Logan_(2017_film)']: res({ title: 'Logan (2017 film)', description: 'American superhero film', originalimage: { source: 'W' } }) });
  const c = await searchCandidates(it('marvel', 'movie', 'Logan', 2017), f);
  assert.equal(c.find((x) => x.source === 'wikipedia').year, 2017);
});
