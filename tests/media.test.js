import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaInfo, isAiring } from '../www/js/media.js';

test('Dual 1080p → 1080p con audio latino e inglés', () => {
  const m = mediaInfo(['Black Clover - S01E001 [Dual 1080p].mkv', 'Black Clover - S01E002 [Dual 1080p].mkv']);
  assert.deepEqual(m.qualities, ['1080p']);
  assert.deepEqual(m.audio, ['Latino', 'Inglés']);
});
test('«Latino» en el nombre cuenta como Dual: latino e inglés', () => {
  const m = mediaInfo(['Loki S01E01 WEB-DL 1080p Latino WWW.X.NET.mkv']);
  assert.deepEqual(m.audio, ['Latino', 'Inglés']);
  assert.equal(m.dual, true);
  assert.deepEqual(m.qualities, ['1080p']);
});
test('Dual Audio y mezcla de calidades se ordenan de mayor a menor', () => {
  const m = mediaInfo(['A [Dual Audio] 480p.mkv', 'B 1080p.mkv', 'C 4K.mkv']);
  assert.deepEqual(m.qualities, ['4K', '1080p', '480p']);
  assert.deepEqual(m.audio, ['Latino', 'Inglés']);
});
test('sin pistas en los nombres → vacío', () => {
  assert.deepEqual(mediaInfo(['S02E04.mkv']), { qualities: [], sources: [], codecs: [], hdr: [], extras: [], audio: [], subs: false, dual: false, vose: false });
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

test('origen del vídeo, códec, HDR y subtítulos', () => {
  const a = mediaInfo(['Arrow - S01E01 - Piloto (x264 1080p NF WEB-DL audio es-419 en subt es-419) [GDriveLatinoHD].mkv']);
  assert.deepEqual(a.qualities, ['1080p']);
  assert.deepEqual(a.sources, ['WEB-DL']);
  assert.deepEqual(a.codecs, ['H.264']);
  assert.deepEqual(a.audio, ['Latino', 'Inglés']);
  assert.equal(a.subs, true);
  const b = mediaInfo(['Coco (2017) BDRip x265 1080p Latino.mkv']);
  assert.deepEqual(b.sources, ['BDRip']);
  assert.deepEqual(b.codecs, ['H.265']);
  assert.equal(b.subs, false);
  const c = mediaInfo(['X 2160p HDR10 DV WEBRip HEVC.mkv', 'X 1080p BRrip.mkv', 'X HDTV 720p.mkv', 'X 60 FPS IMAX.mkv']);
  assert.deepEqual(c.qualities, ['4K', '1080p', '720p']);
  assert.deepEqual(c.sources, ['WEB-DL', 'WEBRip', 'BluRay', 'BRRip', 'BDRip', 'HDTV', 'DVDRip'].filter((s) => ['WEBRip', 'BRRip', 'HDTV'].includes(s)));
  assert.deepEqual(c.hdr, ['HDR10', 'Dolby Vision']);
  assert.deepEqual(c.extras, ['IMAX', '60 FPS']);
  assert.deepEqual(mediaInfo(['Película castellano.mkv']).audio, ['Castellano']);
});

test('Dual y V.O.S.E se marcan aparte', () => {
  assert.equal(mediaInfo(['Pelicula [Dual 1080p].mkv']).dual, true);
  assert.equal(mediaInfo(['Pelicula [Dual Audio] [BRrip].mkv']).dual, true);
  assert.equal(mediaInfo(['Anime 01 vose.mkv']).vose, true);
  assert.equal(mediaInfo(['Serie Subtitulado 720p.mkv']).vose, true);
  assert.equal(mediaInfo(['Pelicula Latino 1080p.mkv']).dual, true); // «Latino» trae también inglés
  assert.equal(mediaInfo(['Pelicula Castellano 1080p.mkv']).dual, false);
});

test('códigos de idioma antes de «subt»: «es-lat en» y «es-419 en-US» traen inglés', () => {
  assert.deepEqual(mediaInfo(['The Green Mile (1999) WEBRip x265 1080p en es-lat subt es [GDRIVELatinoHD.net].mkv']).audio, ['Latino', 'Inglés']);
  assert.deepEqual(mediaInfo(['Mean Girls (2004) 1080p x264 BDRip ( 12 Mbps ) audio DD5_1 es-419 en-US subt es-419 en-US.mkv']).audio, ['Latino', 'Inglés']);
  const v = mediaInfo(['Vincenzo - S01E01 (x264 1080p NF WEB-DL audio es-419 ko subt es) [GDriveLatinoHD].mkv']);
  assert.deepEqual(v.audio, ['Latino', 'Coreano']);
  assert.equal(v.dual, true); // latino y otro idioma, el que sea
  const t = mediaInfo(['Titanic (1997) x264 WEB-DL1080p es-lat es-es en subt en es pt - [GDRIVELatinoHD.NET].mkv']);
  assert.deepEqual(t.audio, ['Latino', 'Inglés', 'Castellano']);
  assert.equal(t.dual, true); // con tres idiomas sigue siendo Dual
  assert.deepEqual(mediaInfo(['Show S01E01 720p es-lat subt en.mkv']).audio, ['Latino']);
  assert.equal(mediaInfo(['Show S01E01 720p es-lat subt en.mkv']).dual, false); // los subtítulos no cuentan
  assert.deepEqual(mediaInfo(['Anime 01 es-419 ja subt es.mkv']).audio, ['Latino', 'Japonés']);
});
