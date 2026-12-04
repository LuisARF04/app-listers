import test from 'node:test';
import assert from 'node:assert/strict';
import { coverSourceFor, findCoverUrl, searchCandidates, createCoverQueue } from '../www/js/covers.js';
import { createStore, memoryAdapter } from '../www/js/store.js';

const it = (collection, kind, title, year = null) => ({ id: `${collection}:${title}:${year ?? ''}`, collection, kind, title, year });
const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => `BLOB(${body})` });
function fake(routes) {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    const r = routes[url];
    if (typeof r === 'function') return r();
    return r ?? res(null, 404);
  };
  f.calls = calls;
  return f;
}

test('coverSourceFor follows the table', () => {
  assert.equal(coverSourceFor(it('animes', 'series', 'A')), 'jikan');
  assert.equal(coverSourceFor(it('dc', 'series', 'A')), 'tvmaze');
  assert.equal(coverSourceFor(it('novelas', 'series', 'A')), 'tvmaze');
  assert.equal(coverSourceFor(it('marvel', 'movie', 'A')), 'wikipedia');
  assert.equal(coverSourceFor(it('juegos', 'game', 'A')), null);
  assert.equal(coverSourceFor(it('programas', 'program', 'A')), null);
  assert.equal(coverSourceFor(it('juegos', 'tool', 'A')), null);
});

test('findCoverUrl: anime uses Jikan large_image_url', async () => {
  const f = fake({ 'https://api.jikan.moe/v4/anime?q=Black%20Clover&limit=5': res({ data: [{ images: { jpg: { large_image_url: 'U1' } } }] }) });
  assert.deepEqual(await findCoverUrl(it('animes', 'series', 'Black Clover'), f), { url: 'U1', source: 'jikan' });
});

test('findCoverUrl: series uses TVMaze original image', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { image: { original: 'U2' } } }]) });
  assert.deepEqual(await findCoverUrl(it('marvel', 'series', 'Loki'), f), { url: 'U2', source: 'tvmaze' });
});

test('findCoverUrl: movie tries Wikipedia titles in order and takes the first 200', async () => {
  const base = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
  const f = fake({ [base + 'Iron_Man_(film)']: res({ originalimage: { source: 'U3' } }) });
  const got = await findCoverUrl(it('marvel', 'movie', 'Iron-Man', 2008), f);
  assert.deepEqual(got, { url: 'U3', source: 'wikipedia' });
  assert.deepEqual(f.calls, [base + 'Iron_Man_(2008_film)', base + 'Iron_Man_(film)']);
});

test('findCoverUrl: nothing found is null; games never call the fetcher', async () => {
  assert.equal(await findCoverUrl(it('animes', 'series', 'Zzz'), fake({ 'https://api.jikan.moe/v4/anime?q=Zzz&limit=5': res({ data: [] }) })), null);
  const f = fake({});
  assert.equal(await findCoverUrl(it('juegos', 'game', 'Balatro'), f), null);
  assert.equal(await findCoverUrl(it('programas', 'program', 'Figma'), f), null);
  assert.equal(f.calls.length, 0);
});

test('searchCandidates lists several matches', async () => {
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=Loki': res([
    { show: { name: 'Loki', premiered: '2021-06-09', image: { original: 'A' } } },
    { show: { name: 'Loki (old)', premiered: null, image: null } },
  ]) });
  const c = await searchCandidates(it('marvel', 'series', 'Loki'), f);
  assert.deepEqual(c, [{ title: 'Loki', year: 2021, url: 'A', source: 'tvmaze' }]);
});

const opts = (fetcher, store) => ({ fetcher, store, intervalMs: 0, retryMs: 0 });

test('queue stores the cover and records "none" when nothing is found', async () => {
  const store = createStore(memoryAdapter());
  const f = fake({
    'https://api.tvmaze.com/search/shows?q=Loki': res([{ show: { image: { original: 'U2' } } }]),
    'U2': res('IMG'),
    'https://api.tvmaze.com/search/shows?q=Nada': res([]),
  });
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('marvel', 'series', 'Loki'), it('marvel', 'series', 'Nada')]);
  await q.idle();
  assert.deepEqual(await store.getCover('marvel:Loki:'), { blob: 'BLOB(IMG)', source: 'tvmaze' });
  assert.deepEqual(await store.getCover('marvel:Nada:'), { blob: null, source: 'none' });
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

test('queue skips titles already marked none until the user changes them', async () => {
  const store = createStore(memoryAdapter());
  await store.setCover('marvel:Nada:', { blob: null, source: 'none' });
  const f = fake({});
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('marvel', 'series', 'Nada')]);
  await q.idle();
  assert.equal(f.calls.length, 0);
});

test('a 429 waits and retries once', async () => {
  const store = createStore(memoryAdapter());
  let n = 0;
  const f = fake({
    'https://api.jikan.moe/v4/anime?q=Naruto&limit=5': () => (++n === 1 ? res(null, 429) : res({ data: [{ images: { jpg: { large_image_url: 'U' } } }] })),
    U: res('IMG'),
  });
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('animes', 'series', 'Naruto')]);
  await q.idle();
  assert.equal(n, 2);
  assert.equal((await store.getCover('animes:Naruto:')).source, 'jikan');
});

test('a second 429 leaves the title unmarked so it is tried again later', async () => {
  const store = createStore(memoryAdapter());
  const f = fake({ 'https://api.jikan.moe/v4/anime?q=Naruto&limit=5': () => res(null, 429) });
  const q = createCoverQueue(opts(f, store));
  q.enqueue([it('animes', 'series', 'Naruto')]);
  await q.idle();
  assert.equal(await store.getCover('animes:Naruto:'), null);
});

test('onProgress reports done/total and games are not queued', async () => {
  const store = createStore(memoryAdapter());
  const seen = [];
  const f = fake({ 'https://api.tvmaze.com/search/shows?q=A': res([]) });
  const q = createCoverQueue({ ...opts(f, store), onProgress: (p) => seen.push(p) });
  q.enqueue([it('dc', 'series', 'A'), it('juegos', 'game', 'Balatro')]);
  await q.idle();
  assert.deepEqual(seen.at(-1), { done: 1, total: 1 });
});

import { coverState } from '../www/js/covers.js';
test('coverState tells downloaded, manual, searched-without-luck, pending and generated apart', () => {
  const series = it('animes', 'series', 'A');
  assert.equal(coverState(series, { blob: 'B', source: 'jikan' }), 'descargada');
  assert.equal(coverState(series, { blob: 'B', source: 'manual' }), 'manual');
  assert.equal(coverState(series, { blob: null, source: 'none' }), 'sin');
  assert.equal(coverState(series, null), 'pendiente');
  assert.equal(coverState(it('juegos', 'game', 'G'), null), 'generada');
});
