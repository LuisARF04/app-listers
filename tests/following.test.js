import test from 'node:test';
import assert from 'node:assert/strict';
import { followFromResult, toggleFollow, isFollowing, followStateForWorker, upcomingFollowed } from '../www/js/following.js';

const NOW = Date.parse('2026-12-10T12:00:00Z');

test('followFromResult: guarda lo necesario para vigilar fechas', () => {
  const f = followFromResult({ key: 'imdb:tt1', title: 'Vengadores: Doomsday', alt: ['Avengers: Doomsday'], year: 2026, type: 'movie', imdb: 'tt1', poster: 'p.jpg', date: '2026-12-18' }, NOW);
  assert.deepEqual(f, { key: 'imdb:tt1', kind: 'movie', title: 'Vengadores: Doomsday', alt: ['Avengers: Doomsday'], year: 2026, imdb: 'tt1', tvmaze: null, poster: 'p.jpg', anime: false, date: '2026-12-18', season: null, where: null, addedAt: NOW });
  const s = followFromResult({ key: 'tvmaze:5:s3', title: 'Show', type: 'series', tvmaze: 5, season: 3, date: '2027-01-04' }, NOW);
  assert.equal(s.kind, 'series');
  assert.equal(s.season, 3);
});

test('toggleFollow / isFollowing: añade y quita por clave', () => {
  const r = { key: 'imdb:tt1', title: 'A', type: 'movie' };
  let list = toggleFollow([], r, NOW);
  assert.equal(isFollowing(list, 'imdb:tt1'), true);
  list = toggleFollow(list, r, NOW);
  assert.deepEqual(list, []);
});

test('followStateForWorker: películas con la fecha conocida y series con la última temporada conocida', () => {
  const list = [
    { key: 'imdb:tt1', kind: 'movie', title: 'Dune', alt: ['Dune: Part Three'], imdb: 'tt1', date: '2026-12-18' },
    { key: 'imdb:tt2', kind: 'movie', title: 'Sin fecha', alt: [], imdb: 'tt2', date: null },
    { key: 'tvmaze:5:s3', kind: 'series', title: 'Show', tvmaze: 5, season: 3, date: '2027-01-04' },
    { key: 'tvmaze:6', kind: 'series', title: 'Otra', tvmaze: 6, season: null, date: null, knownSeason: 4 },
    { key: 'eshop:9', kind: 'game', title: 'Juego', date: '2026-12-20' },
  ];
  assert.deepEqual(followStateForWorker(list, NOW), {
    movies: [{ id: 'imdb:tt1', title: 'Dune', alt: ['Dune: Part Three'], imdb: 'tt1', known: '2026-12-18' }, { id: 'imdb:tt2', title: 'Sin fecha', alt: [], imdb: 'tt2', known: null }],
    // La temporada 3 aún no salió (4 ene): se avisa cuando salga, así que la conocida es la 2.
    series: [{ id: 'tvmaze:5:s3', title: 'Show', tvmaze: 5, knownSeason: 2 }, { id: 'tvmaze:6', title: 'Otra', tvmaze: 6, knownSeason: 4 }],
  });
});

test('upcomingFollowed: lo próximo de Siguiendo, por fecha (para Inicio y el widget)', () => {
  const list = [{ key: 'a', title: 'A', date: '2026-12-25' }, { key: 'b', title: 'B', date: '2026-12-01' }, { key: 'c', title: 'C', date: null }, { key: 'd', title: 'D', date: '2026-12-11' }];
  assert.deepEqual(upcomingFollowed(list, NOW).map((x) => x.key), ['d', 'a', 'c']);
});
