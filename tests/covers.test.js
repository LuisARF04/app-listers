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
  assert.deepEqual(coverSourcesFor(it('animes', 'series', 'A')), ['anilist', 'kitsu', 'shikimori', 'puente', 'puente-es', 'wikipedia']);
  assert.deepEqual(coverSourcesFor(it('marvel', 'series', 'A')), ['puente', 'puente-es', 'tvmaze', 'imdb', 'wikipedia-es', 'wikipedia']);
  assert.deepEqual(coverSourcesFor(it('series', 'series', 'A')), ['puente', 'puente-es', 'tvmaze', 'imdb', 'wikipedia-es', 'wikipedia']);
  assert.deepEqual(coverSourcesFor(it('novelas', 'series', 'A')), ['ecured', 'puente', 'puente-es', 'wikipedia-es', 'tvmaze', 'imdb']);
  assert.deepEqual(coverSourcesFor(it('dc', 'movie', 'A')), ['puente', 'puente-es', 'imdb', 'imdb-num', 'saga', 'wikipedia-es', 'wikipedia', 'anilist', 'kitsu']);
  assert.deepEqual(coverSourcesFor(it('peliculas', 'movie', 'A')), ['puente', 'puente-es', 'imdb', 'imdb-num', 'saga', 'wikipedia-es', 'wikipedia', 'anilist', 'kitsu']);
  assert.deepEqual(coverSourcesFor(it('juegos', 'game', 'A')), ['switch', 'eshop', 'wikipedia', 'imdb', 'wikipedia-es']);
  assert.deepEqual(coverSourcesFor(it('programas', 'program', 'A')), ['iconos', 'sitio', 'wikidata']);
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



test('TVMaze first for series', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { name: 'Loki', premiered: '2021-06-09', image: { original: 'U2' } } }]) });
  assert.deepEqual(await findCoverUrl(it('marvel', 'series', 'Loki'), f), { url: 'U2', source: 'tvmaze' });
});





test('Wikipedia movie tries titles in order and stops at the first hit', async () => {
  const f = fake({
    [WIKI + 'Iron_Man_(film)']: wikiHit('U3'),
  });
  assert.deepEqual(await findCoverUrl(it('marvel', 'movie', 'Iron-Man', 2008), f), { url: 'U3', source: 'wikipedia' });
  const wiki = f.calls.filter((u) => u.startsWith(WIKI));
  assert.deepEqual(wiki, [WIKI + 'Iron_Man_(2008_film)', WIKI + 'Iron_Man_(film)']);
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
    'https://v3.sg.media-imdb.com/suggestion/x/Loki.json': res({ d: [{ l: 'Loki', qid: 'tvSeries', i: { imageUrl: 'https://m/L._V1_.jpg' } }] }),
  });
  const seen = [];
  const got = await findCoverUrl(it('marvel', 'series', 'Loki'), f, { onResult: (n, s) => seen.push([n, s]) });
  assert.equal(got.source, 'imdb');
  assert.deepEqual(seen.find(([n]) => n === 'tvmaze'), ['tvmaze', 'error']);
  assert.deepEqual(seen.find(([n]) => n === 'imdb'), ['imdb', 'ok']);
});

test('an HTTP 403 counts as a failing source, not as "nothing found"', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=A': res(null, 403) });
  const seen = [];
  assert.equal(await findCoverUrl(it('dc', 'series', 'A'), f, { onResult: (n, s) => seen.push([n, s]) }), null);
  assert.deepEqual(seen.find(([n]) => n === 'tvmaze'), ['tvmaze', 'error']);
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
    'https://v3.sg.media-imdb.com/suggestion/x/Loki.json': res({ d: [{ l: 'Loki', y: 2021, qid: 'tvSeries', i: { imageUrl: 'https://m/L._V1_.jpg' } }] }),
  });
  const c = await searchCandidates(it('marvel', 'series', 'Loki'), f);
  assert.deepEqual(c.map((x) => x.source), ['tvmaze', 'imdb']);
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
  assert.deepEqual(out.map((r) => r.source), ['anilist', 'kitsu', 'shikimori', 'imdb', 'imdb-num', 'imdb-year', 'wikidata', 'ecured', 'puente', 'switch', 'eshop', 'sitio', 'saga', 'iconos', 'puente-es', 'tvmaze', 'wikipedia', 'wikipedia-es']);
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
  assert.ok(peak >= 3, `peak ${peak}: varios títulos y fuentes a la vez`);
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
  assert.ok(f.calls.filter((u) => u.startsWith(WIKI_ES))[0] === WIKI_ES + 'Tierra_Brava_(telenovela_cubana)', 'primero el nombre de telenovela cubana');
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
    [WIKI + 'Dune_(2021_film)']: res({ title: 'Dune (2021 film)', originalimage: { source: 'D21' } }),
  });
  assert.deepEqual(await findCoverUrl(it('dc', 'movie', 'Dune', 2021), f), { url: 'D21', source: 'wikipedia' });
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
  const i = f.calls.indexOf(WIKI + 'Hades_(video_game)');
  assert.ok(i >= 0);
  assert.match(f.opts[i]?.headers?.['Api-User-Agent'] ?? '', /Lister/);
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
    [W + 'action=wbgetclaims&entity=Q698&property=P154&format=json&origin=*']: res({ claims: { P154: [{ mainsnak: { datavalue: { value: 'Firefox logo, 2019.svg' } } }] } }),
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

const WD = 'https://www.wikidata.org/w/api.php?';
test('puente: nombre en español → Wikidata → ID de IMDb → carátula exacta (pidiendo solo el ID)', async () => {
  const f = fake({
    [`${WD}action=wbsearchentities&search=Los%20Vengadores&language=es&uselang=es&type=item&limit=7&format=json&origin=*`]: res({ search: [
      { id: 'Q1', label: 'Los Vengadores', description: 'serie de televisión británica de 1961' },
      { id: 'Q3', label: 'Los Vengadores', description: 'grupo de superhéroes de Marvel Comics' },
      { id: 'Q2', label: 'Los Vengadores', description: 'película de 2012 dirigida por Joss Whedon' }] }),
    [`${WD}action=wbgetclaims&entity=Q2&property=P345&format=json&origin=*`]: res({ claims: { P345: [{ mainsnak: { datavalue: { value: 'tt0848228' } } }] } }),
    'https://v3.sg.media-imdb.com/suggestion/x/tt0848228.json': res({ d: [{ id: 'tt0848228', l: 'The Avengers', y: 2012, i: { imageUrl: 'https://m/AV._V1_.jpg' } }] }),
  });
  assert.deepEqual(await findCoverUrl(it('marvel', 'movie', 'Los Vengadores', 2012), f), { url: 'https://m/AV._V1_QL80_UX500_.jpg', source: 'puente' });
  assert.ok(!f.calls.some((u) => u.includes('entity=Q1') || u.includes('entity=Q3')), 'la serie de 1961 y el grupo de cómics se descartan por la descripción');
  assert.ok(!f.calls.some((u) => u.includes('wbgetentities')), 'nunca se descarga la ficha entera');
});


test('IMDb: los cortometrajes (One-Shots de Marvel) también son películas', async () => {
  const f = fake({ 'https://v3.sg.media-imdb.com/suggestion/x/Marvel%20One-Shot%3A%20The%20Consultant%202011.json': res({ d: [
    { l: 'Marvel One-Shot: The Consultant', y: 2011, qid: 'short', i: { imageUrl: 'https://m/C._V1_.jpg' } }] }) });
  assert.equal((await findCoverUrl(it('marvel', 'movie', 'Marvel One-Shot: The Consultant', 2011), f)).source, 'imdb');
});

test('las fuentes se consultan a la vez: la segunda empieza sin esperar a la primera', async () => {
  const started = [];
  let firstDone = false;
  const f = async (url) => {
    started.push([url.includes('wikidata') ? 'puente' : url.includes('imdb') ? 'imdb' : 'otra', firstDone]);
    if (url.includes('wikidata')) { await new Promise((r) => setTimeout(r, 40)); firstDone = true; return res({ search: [] }); }
    return res(null, 404);
  };
  await findCoverUrl(it('peliculas', 'movie', 'Coco', 2017), f);
  const imdb = started.find(([n]) => n === 'imdb');
  assert.equal(imdb[1], false, 'IMDb arrancó antes de que terminara Wikidata');
});

const SW = { '0100152000022000': ['Mario Kart™ 8 Deluxe', 'mk8', 2017], '0100AAA000000000': ['Red Dead Redemption', 'rdr', 2023], '0100BBB000000000': ['Red Dead Redemption 2 Bundle', 'rdr2', 2024] };
test('Switch: icono oficial por el Title ID del archivo', async () => {
  const f = fake({ 'data/switch-icons.json': res(SW) });
  const mk = { ...it('juegos', 'game', 'Mario Kart 8 Deluxe'), titleId: '0100152000022000' };
  assert.deepEqual(await findCoverUrl(mk, f), { url: 'https://img-eshop.cdn.nintendo.net/i/mk8.jpg', source: 'switch' });
});

test('Switch: sin Title ID busca por nombre y prefiere el exacto', async () => {
  const f = fake({ 'data/switch-icons.json': res(SW) });
  assert.equal((await findCoverUrl(it('juegos', 'game', 'Red Dead Redemption'), f)).url, 'https://img-eshop.cdn.nintendo.net/i/rdr.jpg');
});

test('eShop de Nintendo (Europa): busca con nombre en español', async () => {
  const f = fake({ 'https://searching.nintendo-europe.com/es/select?q=Pokemon%20Espada&fq=type%3AGAME&rows=5&wt=json': res({ response: { docs: [
    { title: 'Pokémon Espada', dates_released_dts: ['2019-11-15T00:00:00Z'], image_url_sq_s: 'https://fs/poke.jpg' }] } }) });
  const c = await searchCandidates(it('juegos', 'game', 'Pokemon Espada'), f);
  assert.deepEqual(c.find((x) => x.source === 'eshop'), { title: 'Pokémon Espada', year: 2019, url: 'https://fs/poke.jpg', source: 'eshop' });
});

test('programas: icono a color de dashboard-icons (jsDelivr) por el nombre limpio', async () => {
  const f = fake({ 'data/icon-slugs.json': res(['firefox', 'github', 'visual-studio-code', 'nodejs']) });
  const J = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/';
  assert.equal((await findCoverUrl(it('programas', 'program', 'Firefox Setup 138.0.1'), f)).url, `${J}firefox.png`);
  assert.equal((await findCoverUrl(it('programas', 'program', 'GitHubDesktopSetup-x64'), f)).url, `${J}github.png`);
  assert.equal((await findCoverUrl(it('programas', 'program', 'VS Code Setup 1.109.0'), f)).url, `${J}visual-studio-code.png`);
  assert.equal((await findCoverUrl(it('programas', 'program', 'node-v24.16.0-x64'), f)).url, `${J}nodejs.png`);
});

test('programas: sin logo en Wikidata, el icono de su web oficial', async () => {
  const W = 'https://www.wikidata.org/w/api.php?';
  const f = fake({
    [W + 'action=wbsearchentities&search=Keypirinha&language=en&limit=5&format=json&origin=*']: res({ search: [{ id: 'Q9', label: 'Keypirinha' }] }),
    [W + 'action=wbgetclaims&entity=Q9&property=P856&format=json&origin=*']: res({ claims: { P856: [{ mainsnak: { datavalue: { value: 'https://keypirinha.com/es/' } } }] } }),
  });
  const r = await findCoverUrl(it('programas', 'program', 'KeypirinhaSetup64'), f);
  assert.equal(r.url, 'https://keypirinha.com/apple-touch-icon.png');
  assert.deepEqual(r.alts, ['https://icon.horse/icon/keypirinha.com', 'https://icons.duckduckgo.com/ip3/keypirinha.com.ico']);
});

test('One-Shots de Marvel: también se buscan sin el prefijo «Marvel One-Shot:»', async () => {
  const f = fake({ [WIKI + 'Item_47_(2012_film)']: res(null, 404), [WIKI + 'Item_47']: res({ title: 'Item 47', description: '2012 short film', originalimage: { source: 'I47' } }) });
  assert.equal((await findCoverUrl(it('marvel', 'movie', 'Marvel One-Shot: Item 47', 2012), f)).url, 'I47');
});

test('carreras: dentro de un mismo nivel gana el primero que acierta, sin esperar al lento', async () => {
  let slowDone = false;
  const f = async (url) => {
    if (url.includes('wikidata')) { await new Promise((r) => setTimeout(r, 60)); slowDone = true; return res({ search: [] }); }
    if (url.includes('media-imdb')) return res({ d: [{ l: 'Coco', y: 2017, qid: 'movie', i: { imageUrl: 'https://m/C._V1_.jpg' } }] });
    return res(null, 404);
  };
  const got = await findCoverUrl(it('peliculas', 'movie', 'Coco', 2017), f);
  assert.equal(got.source, 'imdb');
  assert.equal(slowDone, false, 'no esperó a Wikidata');
});

test('puente en español: Wikipedia en español → Wikidata → IMDb', async () => {
  const ES = 'https://es.wikipedia.org/w/api.php?';
  const f = fake({
    [`${ES}action=query&generator=search&gsrsearch=El%20Bueno%2C%20el%20Feo%20y%20el%20Malo&gsrlimit=5&prop=pageprops%7Cdescription&ppprop=wikibase_item&format=json&origin=*`]: res({ query: { pages: {
      7: { index: 2, title: 'El bueno, el feo y el malo (banda sonora)', description: 'álbum de 1966', pageprops: { wikibase_item: 'Q8' } },
      5: { index: 1, title: 'El bueno, el feo y el malo', description: 'película de 1966 dirigida por Sergio Leone', pageprops: { wikibase_item: 'Q9' } } } } }),
    [`${WD}action=wbgetclaims&entity=Q9&property=P345&format=json&origin=*`]: res({ claims: { P345: [{ mainsnak: { datavalue: { value: 'tt0060196' } } }] } }),
    'https://v3.sg.media-imdb.com/suggestion/x/tt0060196.json': res({ d: [{ id: 'tt0060196', l: 'The Good, the Bad and the Ugly', y: 1966, i: { imageUrl: 'https://m/GBU._V1_.jpg' } }] }),
  });
  assert.deepEqual(await findCoverUrl(it('peliculas', 'movie', 'El Bueno, el Feo y el Malo', 1966), f), { url: 'https://m/GBU._V1_QL80_UX500_.jpg', source: 'puente-es' });
});
