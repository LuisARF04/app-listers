import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaInfo, isAiring } from '../www/js/media.js';

test('Dual 1080p → 1080p con audio latino e inglés', () => {
  const m = mediaInfo(['Black Clover - S01E001 [Dual 1080p].mkv', 'Black Clover - S01E002 [Dual 1080p].mkv']);
  assert.deepEqual(m.qualities, ['1080p']);
  assert.deepEqual(m.audio, ['Latino', 'Inglés']);
});
test('WEB-DL 1080p Latino → solo latino', () => {
  const m = mediaInfo(['Loki S01E01 WEB-DL 1080p Latino WWW.X.NET.mkv']);
  assert.deepEqual(m.audio, ['Latino']);
  assert.deepEqual(m.qualities, ['1080p']);
});
test('Dual Audio y mezcla de calidades se ordenan de mayor a menor', () => {
  const m = mediaInfo(['A [Dual Audio] 480p.mkv', 'B 1080p.mkv', 'C 4K.mkv']);
  assert.deepEqual(m.qualities, ['4K', '1080p', '480p']);
  assert.deepEqual(m.audio, ['Latino', 'Inglés']);
});
test('sin pistas en los nombres → vacío', () => {
  assert.deepEqual(mediaInfo(['S02E04.mkv']), { qualities: [], audio: [] });
});
test('«lat» suelto cuenta como latino pero no dentro de otra palabra', () => {
  assert.deepEqual(mediaInfo(['Show S01E01 Lat 720p.mkv']).audio, ['Latino']);
  assert.deepEqual(mediaInfo(['Platoon.mkv']).audio, []);
});
test('isAiring detecta «en emisión» con o sin tilde', () => {
  assert.equal(isAiring('Naruto [En emisión]'), true);
  assert.equal(isAiring('Naruto (EN EMISION)'), true);
  assert.equal(isAiring('Naruto [Temporada 1]'), false);
});
