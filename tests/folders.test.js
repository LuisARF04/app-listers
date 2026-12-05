import test from 'node:test';
import assert from 'node:assert/strict';
import { foldersOf, folderLevel } from '../www/js/library.js';

test('foldersOf agrupa por subcarpeta en el orden del listado', () => {
  const items = [
    { id: 'a', group: 'MCU', path: ['MCU'], bytes: 2 }, { id: 'b', group: 'X-Men', path: ['X-Men'], bytes: 3 }, { id: 'c', group: 'MCU', path: ['MCU'], bytes: 5 },
  ];
  assert.deepEqual(foldersOf(items).map((f) => [f.name, f.items.map((i) => i.id), f.bytes]), [['MCU', ['a', 'c'], 7], ['X-Men', ['b'], 3]]);
  assert.deepEqual(foldersOf([{ id: 'x', group: null, bytes: 1 }]), [], 'sin subcarpetas');
});

test('folderLevel: subcarpetas y títulos sueltos de un nivel', () => {
  const items = [
    { id: 'c', path: ['Películas'], bytes: 1 },
    { id: 'b1', path: ['Sagas', 'Batman'], bytes: 1 }, { id: 'b2', path: ['Sagas', 'Batman'], bytes: 1 },
    { id: 'a1', path: ['Sagas', 'Avatar'], bytes: 1 },
  ];
  const top = folderLevel(items, []);
  assert.deepEqual(top.folders.map((f) => [f.name, f.items.length]), [['Películas', 1], ['Sagas', 3]]);
  const sagas = folderLevel(items, ['Sagas']);
  assert.deepEqual(sagas.folders.map((f) => f.name), ['Batman', 'Avatar']);
  assert.deepEqual(sagas.loose, []);
  assert.deepEqual(folderLevel(items, ['Sagas', 'Batman']).loose.map((i) => i.id), ['b1', 'b2']);
});
