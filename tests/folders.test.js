import test from 'node:test';
import assert from 'node:assert/strict';
import { foldersOf } from '../www/js/library.js';

test('foldersOf agrupa por subcarpeta en el orden del listado', () => {
  const items = [
    { id: 'a', group: 'MCU', bytes: 2 }, { id: 'b', group: 'X-Men', bytes: 3 }, { id: 'c', group: 'MCU', bytes: 5 },
  ];
  assert.deepEqual(foldersOf(items).map((f) => [f.name, f.items.map((i) => i.id), f.bytes]), [['MCU', ['a', 'c'], 7], ['X-Men', ['b'], 3]]);
  assert.deepEqual(foldersOf([{ id: 'x', group: null, bytes: 1 }]), [], 'sin subcarpetas');
});
