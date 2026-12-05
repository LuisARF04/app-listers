import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavStack } from '../www/js/nav.js';

test('la pila de navegación distingue avanzar y volver', () => {
  const n = createNavStack();
  n.visit('#/'); n.visit('#/c/marvel'); n.visit('#/i/x');
  assert.equal(n.previous(), '#/c/marvel');
  assert.equal(n.visit('#/c/marvel'), 'back', 'ir a la pantalla anterior es volver, no una pantalla nueva');
  assert.deepEqual(n.stack, ['#/', '#/c/marvel']);
  assert.equal(n.canGoBack(), true);
  n.visit('#/');
  assert.equal(n.canGoBack(), false);
});

test('replaceTop cambia la pantalla actual sin crecer la pila', () => {
  const n = createNavStack();
  n.visit('#/'); n.visit('#/i/x');
  n.replaceTop('#/c/dc');
  assert.deepEqual(n.stack, ['#/', '#/c/dc']);
});
