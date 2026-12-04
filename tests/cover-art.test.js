import test from 'node:test';
import assert from 'node:assert/strict';
import { generatedCover } from '../www/js/cover-art.js';

test('generatedCover is deterministic and builds initials', () => {
  assert.deepEqual(generatedCover('Loki', 'series'), generatedCover('Loki', 'series'));
  assert.equal(generatedCover('Loki', 'series').initials, 'L');
  assert.equal(generatedCover('Black Clover', 'series').initials, 'BC');
});

test('hue stays in 0..359 for odd titles', () => {
  for (const t of ['Loki', 'Black Clover', '¡¿?!', '', 'Luigi’s Mansion 3', 'X-Men\'97']) {
    const { hue } = generatedCover(t, 'movie');
    assert.ok(Number.isInteger(hue) && hue >= 0 && hue < 360, t);
  }
});

test('games and programs get an icon different from series', () => {
  const s = generatedCover('A', 'series').icon;
  assert.notEqual(generatedCover('A', 'game').icon, s);
  assert.notEqual(generatedCover('A', 'program').icon, s);
});
