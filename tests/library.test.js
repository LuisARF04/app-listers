import test from 'node:test';
import assert from 'node:assert/strict';
import {
  diffCollections, sortItems, filterItems, pendingItems, progressOf, toggleSeen, toggleSeason,
  continueWatching, resolveTheme, searchAll,
} from '../www/js/library.js';

const S = (n, eps = 10) => ({ number: n, episodes: eps, label: `T${n}`, media: { qualities: [], audio: [] } });
const item = (o) => ({ id: o.title, collection: 'marvel', kind: 'movie', title: 'X', year: null, bytes: 0, files: 1, seasons: [], status: 'complete', media: { qualities: [], audio: [] }, ...o });

test('diffCollections: títulos nuevos y episodios añadidos', () => {
  const old = [item({ title: 'A', kind: 'series', seasons: [S(1, 10)] }), item({ title: 'B' })];
  const now = [item({ title: 'A', kind: 'series', seasons: [S(1, 12)] }), item({ title: 'B' }), item({ title: 'C' })];
  assert.deepEqual(diffCollections(old, now), { added: [{ id: 'C', title: 'C' }], grown: [{ id: 'A', title: 'A', episodes: 2 }] });
  assert.deepEqual(diffCollections(null, now), { added: [], grown: [] }, 'la primera carga no cuenta como novedad');
});

test('sortItems por nombre, año (reciente primero) y tamaño', () => {
  const l = [item({ title: 'b', year: 2001, bytes: 5 }), item({ title: 'a', year: 2010, bytes: 1 }), item({ title: 'c', year: null, bytes: 9 })];
  assert.deepEqual(sortItems(l, 'nombre').map((i) => i.title), ['a', 'b', 'c']);
  assert.deepEqual(sortItems(l, 'anio').map((i) => i.title), ['a', 'b', 'c']);
  assert.deepEqual(sortItems(l, 'tamano').map((i) => i.title), ['c', 'b', 'a']);
  assert.deepEqual(sortItems(l, '').map((i) => i.title), ['b', 'a', 'c'], 'sin orden: el del listado');
});

test('filterItems por estado, calidad, audio y visto', () => {
  const l = [
    item({ title: 'a', status: 'complete', media: { qualities: ['1080p'], audio: ['Latino', 'Inglés'] } }),
    item({ title: 'b', status: 'partial', media: { qualities: ['720p'], audio: ['Latino'] } }),
    item({ title: 'c', status: 'airing', media: { qualities: ['1080p'], audio: [] } }),
    item({ title: 'd', status: 'empty' }),
  ];
  const t = (f, w = {}) => filterItems(l, f, w).map((i) => i.title);
  assert.deepEqual(t({ estado: 'completas' }), ['a']);
  assert.deepEqual(t({ estado: 'incompletas' }), ['b', 'd']);
  assert.deepEqual(t({ estado: 'emision' }), ['c']);
  assert.deepEqual(t({ hd: true }), ['a', 'c']);
  assert.deepEqual(t({ latino: true }), ['a', 'b']);
  assert.deepEqual(t({ estado: 'porver' }, { a: { seen: true } }), ['b', 'c', 'd']);
  assert.deepEqual(t({ estado: 'vistas' }, { a: { seen: true } }), ['a']);
});

test('pendingItems: incompletas, sin descargar y en emisión, sin herramientas', () => {
  const l = [item({ title: 'a' }), item({ title: 'b', status: 'partial' }), item({ title: 'c', status: 'airing' }), item({ title: 'd', status: 'empty', kind: 'tool' }), item({ title: 'e', status: 'empty' })];
  assert.deepEqual(pendingItems(l).map((i) => i.title), ['b', 'c', 'e']);
});

test('progreso: película 0/1 → 1/1; serie por temporadas', () => {
  const m = item({ title: 'm' });
  assert.deepEqual(progressOf(m, undefined), { done: 0, total: 1 });
  assert.deepEqual(progressOf(m, toggleSeen(m, undefined)), { done: 1, total: 1 });
  const s = item({ title: 's', kind: 'series', seasons: [S(1), S(2), S(3)] });
  let w = toggleSeason(s, undefined, 1);
  assert.deepEqual(progressOf(s, w), { done: 1, total: 3 });
  assert.equal(w.seen, false);
  w = toggleSeason(s, toggleSeason(s, w, 0), 2);
  assert.deepEqual(progressOf(s, w), { done: 3, total: 3 });
  assert.equal(w.seen, true, 'todas las temporadas vistas = serie vista');
  assert.deepEqual(progressOf(s, toggleSeen(s, w)), { done: 0, total: 3 }, 'desmarcar la serie limpia las temporadas');
});

test('continueWatching: series empezadas sin terminar', () => {
  const a = item({ title: 'a', kind: 'series', seasons: [S(1), S(2)] });
  const b = item({ title: 'b', kind: 'series', seasons: [S(1), S(2)] });
  const watch = { a: { seen: false, seasons: [0] }, b: { seen: true, seasons: [0, 1] } };
  assert.deepEqual(continueWatching([a, b], watch).map((i) => i.title), ['a']);
});

test('resolveTheme: automático sigue al teléfono', () => {
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
});

test('searchAll busca en todas las colecciones', () => {
  const cols = { marvel: { items: [item({ title: 'Loki' })] }, dc: { items: [item({ title: 'Arrow', collection: 'dc' })] } };
  assert.deepEqual(searchAll(cols, 'arr').map((i) => i.title), ['Arrow']);
  assert.deepEqual(searchAll(cols, ' '), []);
});

test('applyOverrides: eliminados fuera y movidos a su nueva carpeta', async () => {
  const { applyOverrides, folderPaths } = await import('../www/js/library.js');
  const cols = { peliculas: { meta: {}, items: [
    { id: 'a', title: 'A', group: 'X', path: ['X'] },
    { id: 'b', title: 'B', group: 'X', path: ['X'] },
    { id: 'c', title: 'C', group: 'Sagas', path: ['Sagas', 'Shrek'] },
  ] } };
  const out = applyOverrides(cols, { deleted: ['b'], moved: { a: ['Sagas', 'Shrek'] } });
  assert.deepEqual(out.peliculas.items.map((i) => [i.id, i.path.join('/'), i.group]), [['a', 'Sagas/Shrek', 'Sagas'], ['c', 'Sagas/Shrek', 'Sagas']]);
  assert.equal(cols.peliculas.items.length, 3, 'no cambia el original');
  assert.deepEqual(folderPaths(cols.peliculas.items).map((p) => p.join('/')), ['X', 'Sagas', 'Sagas/Shrek']);
});
