import test from 'node:test';
import assert from 'node:assert/strict';
import { matchRenamed } from '../www/js/library.js';
import { migrateIds } from '../www/js/importer.js';
import { createStore, memoryAdapter } from '../www/js/store.js';

const mv = (id, title, year, gb, extra = {}) => ({ id, collection: 'peliculas', kind: 'movie', title, year, bytes: gb * 1e9, files: 1, altTitle: null, path: ['Películas'], ...extra });

test('matchRenamed: reconoce el mismo título con otro nombre (año + tamaño, o nombre parecido)', () => {
  const old = [mv('p:valiente:2012', 'Valiente', 2012, 5.05), mv('p:dune:2021', 'Dune', 2021, 12), mv('p:shrek:2001', 'Shrek', 2001, 2), mv('p:igual:2010', 'Igual', 2010, 3)];
  const neu = [mv('p:brave:2012', 'Brave', 2012, 5.05, { altTitle: 'Valiente' }), mv('p:dune-part-one:2021', 'Dune: Part One', 2021, 12.1),
    mv('p:shrek-2:2004', 'Shrek 2', 2004, 2), mv('p:igual:2010', 'Igual', 2010, 3)];
  assert.deepEqual([...matchRenamed(old, neu)], [['p:valiente:2012', 'p:brave:2012'], ['p:dune:2021', 'p:dune-part-one:2021']]);
});

test('matchRenamed: no confunde películas distintas del mismo año', () => {
  const old = [mv('p:a:2020', 'Tenet', 2020, 8)];
  const neu = [mv('p:b:2020', 'Soul', 2020, 3)];
  assert.deepEqual([...matchRenamed(old, neu)], []);
});

test('migrateIds: visto, favoritos, carátula, ficha y movidos pasan al título nuevo', async () => {
  const store = createStore(memoryAdapter());
  await store.setWatch({ 'p:valiente:2012': { seen: true } });
  await store.setFavs(['p:valiente:2012', 'otro']);
  await store.setCover('p:valiente:2012', { source: 'manual', url: 'x' });
  await store.setDetails('p:valiente:2012', { synopsis: 's' });
  await store.setOverrides({ deleted: ['p:valiente:2012'], moved: { 'p:valiente:2012': ['Pixar'] } });
  await migrateIds(store, new Map([['p:valiente:2012', 'p:brave:2012']]));
  assert.deepEqual(await store.getWatch(), { 'p:brave:2012': { seen: true } });
  assert.deepEqual(await store.getFavs(), ['p:brave:2012', 'otro']);
  assert.equal((await store.getCover('p:brave:2012'))?.source, 'manual');
  assert.equal(await store.getCover('p:valiente:2012'), null);
  assert.deepEqual(await store.getDetails('p:brave:2012'), { synopsis: 's' });
  assert.deepEqual(await store.getOverrides(), { deleted: ['p:brave:2012'], moved: { 'p:brave:2012': ['Pixar'] } });
});

test('matchRenamed: si solo coincide el tamaño y hay varias opciones, no adivina', () => {
  const old = [mv('p:x:2019', 'Equis', 2019, 2.00), mv('p:y:2019', 'Ye', 2019, 2.01)];
  const neu = [mv('p:a:2019', 'Alfa', 2019, 2.005), mv('p:b:2019', 'Beta', 2019, 2.008)];
  assert.deepEqual([...matchRenamed(old, neu)], []);
  // Con una sola opción por tamaño, sí (el archivo es el mismo, cambió el nombre).
  assert.deepEqual([...matchRenamed([mv('p:x:2019', 'Equis', 2019, 2)], [mv('p:a:2019', 'Alfa', 2019, 2)])], [['p:x:2019', 'p:a:2019']]);
});
