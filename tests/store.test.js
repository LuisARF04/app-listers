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
