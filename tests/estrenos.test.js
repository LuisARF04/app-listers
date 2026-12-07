import test from 'node:test';
import assert from 'node:assert/strict';
import { PLATFORMS, monthRange, monthlySeries, monthlyFilms, monthlyDigital, platformOf } from '../www/js/estrenos.js';

const res = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const NOW = Date.parse('2026-12-06T15:00:00Z');

test('monthRange: días del mes en curso', () => {
  const r = monthRange(NOW);
  assert.equal(r.start, '2026-12-01');
  assert.equal(r.next, '2027-01-01');
  assert.equal(r.days.length, 31);
  assert.equal(r.label, 'diciembre de 2026');
});

test('platformOf: reconoce nombres de TVMaze y Wikidata', () => {
  assert.equal(platformOf('Netflix'), 'netflix');
  assert.equal(platformOf('Amazon Prime Video'), 'prime');
  assert.equal(platformOf('Max'), 'hbo');
  assert.equal(platformOf('HBO'), 'hbo');
  assert.equal(platformOf('Apple TV+'), 'apple');
  assert.equal(platformOf('Fox'), null);
  assert.ok(PLATFORMS.length >= 8);
});

test('monthlySeries: solo estrenos de serie o temporada en las plataformas elegidas', async () => {
  const show = (id, name, ch, extra = {}) => ({ id, name, webChannel: ch ? { name: ch } : null, network: null, premiered: '2026-12-03', image: { medium: `https://img/${id}.jpg` }, externals: { imdb: `tt${id}` }, ...extra });
  const day = (d) => [
    { season: 1, number: 1, airdate: d, _embedded: { show: show(1, 'Nueva', 'Netflix') } },
    { season: 3, number: 1, airdate: d, _embedded: { show: show(2, 'Vuelve', 'Disney+') } },
    { season: 3, number: 2, airdate: d, _embedded: { show: show(2, 'Vuelve', 'Disney+') } },
    { season: 1, number: 1, airdate: d, _embedded: { show: show(3, 'Otra', 'Peacock') } },
  ];
  const f = async (url) => {
    const d = /date=([\d-]+)/.exec(url)?.[1];
    if (url.startsWith('https://api.tvmaze.com/schedule/web?') && d === '2026-12-05') return res(day(d));
    return res([]);
  };
  const r = await monthlySeries(f, ['netflix', 'disney'], NOW);
  assert.deepEqual(r.map((x) => [x.title, x.season, x.platform, x.date, x.newShow]), [['Nueva', 1, 'netflix', '2026-12-05', true], ['Vuelve', 3, 'disney', '2026-12-05', false]]);
  assert.equal(r[0].imdb, 'tt1');
});

test('monthlyFilms: estreno real del mes, separado en plataformas y cines', async () => {
  const b = (id, label, first, links, dists, imdb) => ({ f: { value: `http://www.wikidata.org/entity/${id}` }, fLabel: { value: label }, first: { value: `${first}T00:00:00Z` }, links: { value: String(links) }, dists: { value: dists }, ...(imdb ? { imdb: { value: imdb } } : {}) });
  const f = async (url) => (url.startsWith('https://query.wikidata.org/sparql') ? res({ results: { bindings: [
    b('Q1', 'Película Netflix', '2026-12-12', 3, 'Netflix', 'tt1'),
    b('Q2', 'Taquillazo', '2026-12-18', 60, 'Walt Disney Studios Motion Pictures', 'tt2'),
    b('Q3', 'Desconocida', '2026-12-10', 1, '', 'tt3'),
    b('Q4', 'Peacock film', '2026-12-04', 4, 'Peacock', 'tt4'),
  ] } }) : res({}));
  const r = await monthlyFilms(f, ['netflix'], NOW);
  assert.deepEqual(r.platform.map((x) => [x.title, x.platform, x.date]), [['Película Netflix', 'netflix', '2026-12-12']]);
  assert.deepEqual(r.cinema.map((x) => x.title), ['Taquillazo']);
});

test('monthlyDigital: lo que sale en digital este mes (DVDsReleaseDates)', async () => {
  const html = '<td class="reldate">Tuesday November 24, 2026</td><a href="/movies/1/a">Vieja</a><td class="reldate">Tuesday December 8, 2026</td><a href="/movies/2/b">Nueva digital</a><td class="reldate">Tuesday January 5, 2027</td><a href="/movies/3/c">Futura</a>';
  const r = await monthlyDigital(async () => res(html), NOW);
  assert.deepEqual(r.map((x) => [x.title, x.date]), [['Nueva digital', '2026-12-08']]);
});
