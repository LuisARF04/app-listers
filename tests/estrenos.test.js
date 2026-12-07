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

import { parseUsFilmList, monthlyCinemaWiki } from '../www/js/estrenos.js';
const WIKI = `== October–December ==
{| class="wikitable sortable" style="width:100%"
|-
! colspan="2" style="width:6%;" | Opening !! style="width:21%;" | Title !! style="width:16%;" | Production company !! class="unsortable" | Cast and crew !! class="unsortable" style="width:1%;" | {{Abbr|Ref.|Reference}}
|-
! rowspan="3" style="text-align:center; background:#ffa07a;" | N<br />O<br />V
| rowspan="2" style="text-align:center;" | '''20'''
| ''[[Hunger Games: Sunrise on the Reaping]]'' || [[Lionsgate Films]] || Francis Lawrence (director) || <ref name="a"/>
|-
| ''[[Other Nov Film (film)|Other Nov Film]]'' || Studio || x || <ref/>
|-
! rowspan="4" style="text-align:center; background:#98fb98;" | D<br />E<br />C<br />E<br />M<br />B<br />E<br />R
| style="text-align:center;" | '''4'''
| ''Untitled Thing'' || Studio || x || <ref/>
|-
| rowspan="2" style="text-align:center;" | '''18'''
| ''[[Avengers: Doomsday]]'' || [[Marvel Studios]] || Russo brothers || <ref/>
|-
| ''[[Dune: Part Three]]'' || [[Legendary Pictures]] || Denis Villeneuve || <ref/>
|-
| style="text-align:center;" | '''25'''
| ''[[The Christmas Movie (2026 film)|The Christmas Movie]]'' || Studio || x || <ref/>
|}`;

test('parseUsFilmList: mes y día con rowspan, títulos enlazados o no', () => {
  const r = parseUsFilmList(WIKI, 2026).filter((x) => x.date.startsWith('2026-12'));
  assert.deepEqual(r.map((x) => [x.title, x.date, x.page]), [
    ['Untitled Thing', '2026-12-04', null],
    ['Avengers: Doomsday', '2026-12-18', 'Avengers: Doomsday'],
    ['Dune: Part Three', '2026-12-18', 'Dune: Part Three'],
    ['The Christmas Movie', '2026-12-25', 'The Christmas Movie (2026 film)'],
  ]);
  assert.equal(parseUsFilmList(WIKI, 2026).find((x) => x.title === 'Other Nov Film').date, '2026-11-20');
});

test('monthlyCinemaWiki: estrenos en cines del mes con nombre en español e IMDb', async () => {
  const f = async (url) => {
    if (url.includes('action=parse')) return res({ parse: { wikitext: WIKI } });
    if (url.includes('wbgetentities')) return res({ entities: {
      Q1: { sitelinks: { enwiki: { title: 'Avengers: Doomsday' } }, labels: { es: { value: 'Vengadores: Doomsday' } }, claims: { P345: [{ mainsnak: { datavalue: { value: 'tt21357150' } } }] } },
      Q2: { sitelinks: { enwiki: { title: 'Dune: Part Three' } }, labels: { es: { value: 'Dune: Parte tres' } }, claims: {} } } });
    return res({});
  };
  const r = await monthlyCinemaWiki(f, NOW);
  assert.deepEqual(r.map((x) => [x.title, x.date, x.imdb]), [
    ['Untitled Thing', '2026-12-04', null], ['Vengadores: Doomsday', '2026-12-18', 'tt21357150'], ['Dune: Parte tres', '2026-12-18', null], ['The Christmas Movie', '2026-12-25', null]]);
  assert.deepEqual(r[1].alt, ['Avengers: Doomsday']);
});

import { mergeCinema } from '../www/js/estrenos.js';
test('mergeCinema: une Wikipedia y Wikidata sin repetir (por IMDb o por nombre)', () => {
  const wiki = [{ key: 'imdb:tt1', title: 'Vengadores: Doomsday', alt: ['Avengers: Doomsday'], date: '2026-12-18', imdb: 'tt1' }, { key: 'wp:Dune: Part Three', title: 'Dune: Part Three', alt: [], date: '2026-12-18', imdb: null }];
  const wd = [{ key: 'imdb:tt1', title: 'Avengers: Doomsday', date: '2026-12-18', imdb: 'tt1' }, { key: 'wd:Q9', title: 'Dune: Part Three', date: '2026-12-18', imdb: null }, { key: 'imdb:tt5', title: 'Film francés', date: '2026-12-10', imdb: 'tt5' }];
  assert.deepEqual(mergeCinema(wiki, wd, []).map((x) => x.title), ['Film francés', 'Vengadores: Doomsday', 'Dune: Part Three']);
  assert.deepEqual(mergeCinema(wiki, wd, [{ imdb: 'tt1', title: 'x' }]).map((x) => x.title), ['Film francés', 'Dune: Part Three'], 'lo que es de plataforma no va a cines');
});
