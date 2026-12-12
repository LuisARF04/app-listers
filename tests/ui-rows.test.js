import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estrenosRowHtml } from '../www/js/ui.js';

test('Inicio: cada próximo estreno lleva su clave para abrir su ficha', () => {
  const html = estrenosRowHtml([{ key: 'imdb:tt1', title: 'Avengers: Doomsday', kind: 'movie', date: '2026-12-18', where: 'Cines' }], 'Próximos estrenos');
  assert.match(html, /<a class="card" href="#\/estrenos" data-ekey="imdb:tt1">/);
  assert.match(html, /<h2 class="sec seclink"><a href="#\/estrenos">/, 'el título de la fila sigue llevando a Estrenos');
});
