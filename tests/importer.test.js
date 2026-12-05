import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { importLst } from '../www/js/importer.js';
import { createStore, memoryAdapter } from '../www/js/store.js';

const bytes = (k) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/${k}.lst`, import.meta.url)));
const never = async () => { throw new Error('no debía preguntar'); };

test('a valid Marvel listing is detected by name and replaces the collection', async () => {
  const store = createStore(memoryAdapter());
  await store.saveCollection('marvel', [{ id: 'old' }], { fileName: 'x', loadedAt: 1 });
  const r = await importLst({ name: 'Marvel (HD).lst', bytes: bytes('marvel') }, store, never);
  assert.equal(r.ok, true);
  assert.equal(r.collection, 'marvel');
  const got = await store.loadCollection('marvel');
  assert.equal(got.items.length, r.items);
  assert.ok(!got.items.some((i) => i.id === 'old'));
  assert.equal(got.meta.fileName, 'Marvel (HD).lst');
});

test('an unknown name asks which collection and uses the answer', async () => {
  const store = createStore(memoryAdapter());
  const r = await importLst({ name: 'raro.lst', bytes: bytes('dc') }, store, async () => 'dc');
  assert.deepEqual([r.ok, r.collection], [true, 'dc']);
  assert.ok((await store.loadCollection('dc')).items.length > 0);
});

test('cancelling the question touches nothing', async () => {
  const store = createStore(memoryAdapter());
  const r = await importLst({ name: 'raro.lst', bytes: bytes('dc') }, store, async () => null);
  assert.deepEqual(r, { ok: false, reason: 'cancelado' });
  assert.equal(await store.loadCollection('dc'), null);
});

test('a file that is not a listing keeps the previous collection', async () => {
  const store = createStore(memoryAdapter());
  await importLst({ name: 'Novelas.lst', bytes: bytes('novelas') }, store, never);
  const before = await store.loadCollection('novelas');
  const r = await importLst({ name: 'Novelas.lst', bytes: new TextEncoder().encode('hola') }, store, never);
  assert.deepEqual(r, { ok: false, reason: 'no-es-listado' });
  assert.deepEqual(await store.loadCollection('novelas'), before);
});

test('importing the same listing twice gives the same item count', async () => {
  const store = createStore(memoryAdapter());
  const a = await importLst({ name: 'Juegos (NS).lst', bytes: bytes('juegos') }, store, never);
  const b = await importLst({ name: 'Juegos (NS).lst', bytes: bytes('juegos') }, store, never);
  assert.equal(a.items, b.items);
  assert.equal((await store.loadCollection('juegos')).items.length, a.items);
});

test('al reemplazar una colección guarda las novedades frente al listado anterior', async () => {
  const store = createStore(memoryAdapter());
  await store.saveCollection('marvel', [], { fileName: 'x', loadedAt: 1 });
  const r = await importLst({ name: 'Marvel (HD).lst', bytes: bytes('marvel') }, store, never);
  assert.ok(r.news.added.length > 0);
  assert.deepEqual((await store.getNews()).marvel, r.news);
  await importLst({ name: 'Marvel (HD).lst', bytes: bytes('marvel') }, store, never);
  assert.equal((await store.getNews()).marvel, undefined, 'sin cambios no queda novedad');
});

test('varias partes: «-1» se suma a la colección y volver a cargarla la reemplaza', async () => {
  const store = createStore(memoryAdapter());
  const enc = (s) => new TextEncoder().encode(s);
  const p0 = ['Serie A [2020] [HD]\\', '   A - S01E01.mkv     10', 'total files 1    total size 10'].join('\n');
  const p1 = ['Serie B [2021] [HD]\\', '   B - S01E01.mkv     10', 'total files 1    total size 10'].join('\n');
  const p1b = ['Serie C [2022] [HD]\\', '   C - S01E01.mkv     10', 'total files 1    total size 10'].join('\n');
  await importLst({ name: 'Series [HD].lst', bytes: enc(p0) }, store, never);
  await importLst({ name: 'Series [HD]-1.lst', bytes: enc(p1) }, store, never);
  assert.deepEqual((await store.loadCollection('series')).items.map((i) => i.title), ['Serie A', 'Serie B']);
  await importLst({ name: 'Series [HD]-1.lst', bytes: enc(p1b) }, store, never);
  assert.deepEqual((await store.loadCollection('series')).items.map((i) => i.title), ['Serie A', 'Serie C']);
  assert.deepEqual(Object.keys(await store.getParts('series')), ['part0', 'part1']);
});
