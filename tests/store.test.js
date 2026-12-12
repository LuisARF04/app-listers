import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryAdapter } from '../www/js/store.js';

const item = (title) => ({ id: `animes:${title}:`, collection: 'animes', title });
const meta = { fileName: 'Animes (HD).lst', loadedAt: 1 };

test('saveCollection then loadCollection returns the same items and meta', async () => {
  const s = createStore(memoryAdapter());
  await s.saveCollection('animes', [item('a'), item('b')], meta);
  const got = await s.loadCollection('animes');
  assert.deepEqual(got.items.map((i) => i.title), ['a', 'b']);
  assert.deepEqual(got.meta, meta);
});

test('loadCollection of an unknown collection is null', async () => {
  assert.equal(await createStore(memoryAdapter()).loadCollection('dc'), null);
});

test('saving the same collection again replaces it', async () => {
  const s = createStore(memoryAdapter());
  await s.saveCollection('animes', [item('a'), item('b')], meta);
  await s.saveCollection('animes', [item('c')], { ...meta, loadedAt: 2 });
  const got = await s.loadCollection('animes');
  assert.deepEqual(got.items.map((i) => i.title), ['c']);
  assert.equal(got.meta.loadedAt, 2);
});

test('loadAll returns only the collections that were saved', async () => {
  const s = createStore(memoryAdapter());
  await s.saveCollection('animes', [item('a')], meta);
  await s.saveCollection('dc', [item('x')], meta);
  const all = await s.loadAll();
  assert.deepEqual(Object.keys(all).sort(), ['animes', 'dc']);
});

test('a cover survives re-saving its collection; unknown id is null', async () => {
  const s = createStore(memoryAdapter());
  await s.setCover('animes:a:', { blob: 'BLOB', source: 'manual' });
  await s.saveCollection('animes', [item('a')], meta);
  assert.deepEqual(await s.getCover('animes:a:'), { blob: 'BLOB', source: 'manual' });
  assert.equal(await s.getCover('nope'), null);
});

test('theme round-trips and defaults to dark', async () => {
  const s = createStore(memoryAdapter());
  assert.equal(await s.getTheme(), 'dark');
  await s.setTheme('light');
  assert.equal(await s.getTheme(), 'light');
});

test('clearCover removes one cover', async () => {
  const s = createStore(memoryAdapter());
  await s.setCover('x', { blob: 'B', source: 'tvmaze' });
  await s.clearCover('x');
  assert.equal(await s.getCover('x'), null);
});

test('loadAllCovers returns every cover; clearAutoCovers keeps only manual ones', async () => {
  const s = createStore(memoryAdapter());
  await s.setCover('a', { blob: 'B', source: 'tvmaze' });
  await s.setCover('b', { blob: 'M', source: 'manual' });
  await s.setCover('c', { blob: null, source: 'none' });
  assert.deepEqual(Object.keys(await s.loadAllCovers()).sort(), ['a', 'b', 'c']);
  await s.clearAutoCovers();
  assert.deepEqual(Object.keys(await s.loadAllCovers()), ['b']);
});

test('flags round-trip', async () => {
  const s = createStore(memoryAdapter());
  assert.equal(await s.getFlag('x'), false);
  await s.setFlag('x');
  assert.equal(await s.getFlag('x'), true);
});

test('vistos, favoritos y novedades se guardan', async () => {
  const s = createStore(memoryAdapter());
  assert.deepEqual(await s.getWatch(), {});
  await s.setWatch({ a: { seen: true, seasons: [] } });
  assert.deepEqual(await s.getWatch(), { a: { seen: true, seasons: [] } });
  assert.deepEqual(await s.getFavs(), []);
  await s.setFavs(['a']);
  assert.deepEqual(await s.getFavs(), ['a']);
  await s.setNews({ dc: { added: [], grown: [] } });
  assert.deepEqual(Object.keys(await s.getNews()), ['dc']);
});

test('copia de seguridad: exporta tema, vistos, favoritos y carátulas manuales, y las restaura', async () => {
  const a = createStore(memoryAdapter());
  await a.setTheme('auto');
  await a.setWatch({ x: { seen: true, seasons: [] } });
  await a.setFavs(['x']);
  await a.setCover('x', { blob: 'IMG', source: 'manual' });
  await a.setCover('y', { blob: 'AUTO', source: 'tvmaze' });
  const toText = async (b) => `T:${b}`;
  const data = await a.exportBackup(toText);
  assert.deepEqual(Object.keys(data.covers), ['x']);
  assert.equal(data.covers.x, 'T:IMG');
  const b = createStore(memoryAdapter());
  await b.importBackup(JSON.parse(JSON.stringify(data)), async (t) => t.slice(2));
  assert.equal(await b.getTheme(), 'auto');
  assert.deepEqual(await b.getFavs(), ['x']);
  assert.deepEqual(await b.getWatch(), { x: { seen: true, seasons: [] } });
  assert.deepEqual(await b.getCover('x'), { blob: 'IMG', source: 'manual' });
  await assert.rejects(b.importBackup({ app: 'otra' }, async () => ''), /no-es-copia/);
});

test('guarda el texto original del listado para poder reconstruirlo', async () => {
  const s = createStore(memoryAdapter());
  assert.equal(await s.getRaw('dc'), null);
  await s.setRaw('dc', 'TXT');
  assert.equal(await s.getRaw('dc'), 'TXT');
});

test('store: loadAll y loadAllCovers leen todo de una vez (entries por prefijo)', async () => {
  const { memoryAdapter, createStore } = await import('../www/js/store.js');
  const kv = memoryAdapter();
  let gets = 0;
  const counted = { ...kv, get: (k) => { gets++; return kv.get(k); } };
  const s = createStore(counted);
  await s.saveCollection('marvel', [{ id: 'a' }], { n: 1 });
  await kv.set('cover:a', { blob: 1, source: 'imdb' });
  await kv.set('cover:b', { blob: 2, source: 'none' });
  await kv.set('meta:x', 1);
  gets = 0;
  assert.deepEqual(Object.keys(await s.loadAll()), ['marvel']);
  assert.deepEqual(Object.keys(await s.loadAllCovers()).sort(), ['a', 'b']);
  assert.equal(gets, 0, 'sin un get por clave');
});
