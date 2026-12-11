import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionStats } from '../www/js/stats.js';

const it = (id, collection, kind, year, gb, q, audio, extra = {}) => ({ id, collection, kind, year, bytes: gb * 1e9, media: { qualities: q, audio, subs: false }, status: 'complete', seasons: [], ...extra });

test('collectionStats: totales, por colección, calidad, audio, décadas y lo visto', () => {
  const items = [
    it('a', 'peliculas', 'movie', 1999, 2, ['720p'], ['Latino']),
    it('b', 'peliculas', 'movie', 2012, 5, ['1080p'], ['Latino', 'Inglés']),
    it('c', 'peliculas', 'movie', 2024, 20, ['2160p'], ['Inglés']),
    it('d', 'series', 'series', 2019, 40, ['1080p'], ['Latino'], { seasons: [{}, {}] }),
    it('e', 'programas', 'program', null, 1, [], []),
    it('f', 'peliculas', 'movie', 2023, 4, [], [], { wanted: true }),
  ];
  const watch = { a: { seen: true }, d: { seasons: [0] } };
  const s = collectionStats(items, watch, [['peliculas', 'Películas'], ['series', 'Series'], ['programas', 'Programas PC']]);
  assert.deepEqual(s.total, { titles: 5, bytes: 68e9 });
  assert.deepEqual(s.byCollection.map((c) => [c.name, c.count]), [['Películas', 3], ['Series', 1], ['Programas PC', 1]]);
  assert.deepEqual(s.quality, [['4K', 1], ['1080p', 2], ['720p', 1], ['Sin dato', 0]]);
  assert.equal(s.latino, 3);
  assert.deepEqual(s.decades, [['1990s', 1], ['2010s', 2], ['2020s', 1]]);
  assert.deepEqual(s.seen, { titles: 1, of: 4, inProgress: 1 });
  assert.equal(s.biggest[0].id, 'd');
});

test('collectionStats: audios en un solo grupo por título', () => {
  const mk = (id, audio, flags = {}) => ({ id, collection: 'peliculas', kind: 'movie', year: 2020, bytes: 1, media: { qualities: [], audio, subs: false, dual: false, vose: false, ...flags }, status: 'complete', seasons: [] });
  const items = [mk('a', ['Latino', 'Inglés'], { dual: true }), mk('b', ['Latino', 'Inglés']), mk('c', ['Latino']), mk('d', ['Castellano']),
    mk('e', ['Inglés'], { vose: true }), mk('f', [], { subs: true }), mk('g', [])];
  assert.deepEqual(collectionStats(items, {}, []).audios, [['Dual Audio', 2], ['Latino', 1], ['Castellano', 1], ['V.O.S.E', 2], ['Sin dato', 1]]);
});
