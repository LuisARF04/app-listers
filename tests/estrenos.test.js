import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDigitalReleases } from '../www/js/releases.js';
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
  assert.deepEqual(r.cinema, [], 'los cines ya no salen de Wikidata (la consulta era muy pesada)');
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
| ''[[Tiny Indie Film]]'' || [[Neon (company)|Neon]] || x || <ref/>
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
    ['Tiny Indie Film', '2026-12-18', 'Tiny Indie Film'],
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
    ['Untitled Thing', '2026-12-04', null], ['Vengadores: Doomsday', '2026-12-18', 'tt21357150'], ['Tiny Indie Film', '2026-12-18', null], ['Dune: Parte tres', '2026-12-18', null], ['The Christmas Movie', '2026-12-25', null]]);
  assert.deepEqual(r[1].alt, ['Avengers: Doomsday']);
});

import { mergeCinema } from '../www/js/estrenos.js';
test('mergeCinema: une Wikipedia y Wikidata sin repetir (por IMDb o por nombre)', () => {
  const wiki = [{ key: 'imdb:tt1', title: 'Vengadores: Doomsday', alt: ['Avengers: Doomsday'], date: '2026-12-18', imdb: 'tt1' }, { key: 'wp:Dune: Part Three', title: 'Dune: Part Three', alt: [], date: '2026-12-18', imdb: null }];
  const wd = [{ key: 'imdb:tt1', title: 'Avengers: Doomsday', date: '2026-12-18', imdb: 'tt1' }, { key: 'wd:Q9', title: 'Dune: Part Three', date: '2026-12-18', imdb: null }, { key: 'imdb:tt5', title: 'Film francés', date: '2026-12-10', imdb: 'tt5' }];
  assert.deepEqual(mergeCinema(wiki, wd, []).map((x) => x.title), ['Film francés', 'Vengadores: Doomsday', 'Dune: Part Three']);
  assert.deepEqual(mergeCinema(wiki, wd, [{ imdb: 'tt1', title: 'x' }]).map((x) => x.title), ['Film francés', 'Dune: Part Three'], 'lo que es de plataforma no va a cines');
});

test('parseUsFilmList: marca los grandes estudios; monthlyCinemaWiki solo deja esos si se pide', async () => {
  const r = parseUsFilmList(WIKI, 2026);
  assert.equal(r.find((x) => x.title === 'Avengers: Doomsday').big, true);
  assert.equal(r.find((x) => x.title === 'Tiny Indie Film').big, false);
  assert.equal(r.find((x) => x.title === 'Dune: Part Three').big, true);
  const f = async (url) => (url.includes('action=parse') ? res({ parse: { wikitext: WIKI } }) : res({ entities: {} }));
  const big = await monthlyCinemaWiki(f, NOW, { bigOnly: true });
  assert.deepEqual(big.map((x) => x.title), ['Avengers: Doomsday', 'Dune: Part Three']);
});

test('parseUsFilmList: mes en una sola celda («December») y día sin negrita', () => {
  const t = `{|\n|-\n! rowspan="2" | December\n| rowspan="2" | 18\n| ''[[Dune: Part Three]]'' || [[Warner Bros. Pictures]] || x\n|-\n| ''[[Avengers: Doomsday]]'' || [[Marvel Studios]] || x\n|}`;
  assert.deepEqual(parseUsFilmList(t, 2026).map((x) => [x.title, x.date]), [['Dune: Part Three', '2026-12-18'], ['Avengers: Doomsday', '2026-12-18']]);
});

test('monthlySeries: solo inglés, español y anime; fuera especiales y premios', async () => {
  const show = (id, name, lang, extra = {}) => ({ id, name, language: lang, type: 'Scripted', genres: [], webChannel: { name: 'Netflix' }, image: null, externals: {}, ...extra });
  const eps = (d) => [
    { season: 1, number: 1, airdate: d, _embedded: { show: show(1, 'Bunt', 'Polish') } },
    { season: 1, number: 1, airdate: d, _embedded: { show: show(2, 'Serie USA', 'English') } },
    { season: 1, number: 1, airdate: d, _embedded: { show: show(3, 'Serie MX', 'Spanish') } },
    { season: 1, number: 1, airdate: d, _embedded: { show: show(4, 'Anime', 'Japanese', { type: 'Animation', genres: ['Anime'] }) } },
    { season: 1, number: 1, airdate: d, _embedded: { show: show(5, 'Drama JP', 'Japanese') } },
    { season: 1, number: 1, airdate: d, _embedded: { show: show(6, 'Hall of Fame', 'English', { type: 'Award Show' }) } },
  ];
  const f = async (url) => (url.includes('date=2026-12-09') && url.includes('/web?') ? res(eps('2026-12-09')) : res([]));
  const r = await monthlySeries(f, ['netflix'], NOW);
  assert.deepEqual(r.map((x) => x.title), ['Anime', 'Serie MX', 'Serie USA']);
});

test('monthlyFilms: en plataformas solo inglés, español o anime japonés', async () => {
  const b = (id, label, lang, extra = {}) => ({ f: { value: `x/${id}` }, fLabel: { value: label }, first: { value: '2026-12-12T00:00:00Z' }, links: { value: '5' }, dists: { value: 'Netflix' }, langs: { value: lang }, ...extra });
  const f = async () => res({ results: { bindings: [b('Q1', 'Polaca', 'Polish'), b('Q2', 'Americana', 'English'), b('Q3', 'Sin idioma', ''), b('Q4', 'Anime peli', 'Japanese', { genres: { value: 'anime film' } }), b('Q5', 'Japonesa', 'Japanese')] } });
  const r = await monthlyFilms(f, ['netflix'], NOW);
  assert.deepEqual(r.platform.map((x) => x.title).sort(), ['Americana', 'Anime peli', 'Sin idioma']);
});

import { parseTheaterReleases, monthlyCinemaDvd } from '../www/js/estrenos.js';
const DVD_NEW = `<div><b>Week of December 4, 2026</b> (last week)</div>
<a href="https://www.dvdsreleasedates.com/movies/12400/violent-night-2"><img src="/posters/110/V/Violent-Night-2-2026.jpg" alt="Violent Night 2"></a>
<a class="title" href="https://www.dvdsreleasedates.com/movies/12400/violent-night-2">Violent Night 2</a>
<div><b>Week of December 18, 2026</b> (next week)</div>
<a href="/movies/11000/avengers-doomsday"><img src="https://www.dvdsreleasedates.com/images/movies/A/Avengers-Doomsday.jpg"></a>
<a href="/movies/11000/avengers-doomsday">Avengers: Doomsday</a>
<a href="/movies/11001/dune-part-three">Dune: Part Three</a>
<div><b>Week of January 1, 2027</b></div>
<a href="/movies/13000/next-year">Next Year Film</a>`;

test('parseTheaterReleases: semanas de estreno en cines con póster', () => {
  const r = parseTheaterReleases(DVD_NEW);
  assert.deepEqual(r.map((x) => [x.title, x.date]), [['Violent Night 2', '2026-12-04'], ['Avengers: Doomsday', '2026-12-18'], ['Dune: Part Three', '2026-12-18'], ['Next Year Film', '2027-01-01']]);
  assert.equal(r[0].poster, 'https://www.dvdsreleasedates.com/posters/110/V/Violent-Night-2-2026.jpg');
  assert.equal(r[1].poster, 'https://www.dvdsreleasedates.com/images/movies/A/Avengers-Doomsday.jpg');
  assert.equal(r[2].poster, null);
});

test('monthlyCinemaDvd: estrenos en cines de este mes (DVDsReleaseDates «New Movies»)', async () => {
  const f = async (url) => (url === 'https://www.dvdsreleasedates.com/new-movies-2026/' ? res(DVD_NEW) : res('', 404));
  const r = await monthlyCinemaDvd(f, NOW);
  assert.deepEqual(r.map((x) => [x.title, x.date, x.kind]), [['Violent Night 2', '2026-12-04', 'movie'], ['Avengers: Doomsday', '2026-12-18', 'movie'], ['Dune: Part Three', '2026-12-18', 'movie']]);
});

import { cinemaBigOnly } from '../www/js/estrenos.js';
test('cinemaBigOnly: quita las pequeñas según Wikipedia y no repite', () => {
  const dvd = [{ title: 'Avengers: Doomsday', date: '2026-12-18' }, { title: 'Josephine', date: '2026-12-04' }, { title: 'Desconocida', date: '2026-12-11' }];
  const wiki = [{ title: 'Vengadores: Doomsday', alt: ['Avengers: Doomsday'], date: '2026-12-18', big: true }, { title: 'Josephine', alt: [], date: '2026-12-04', big: false }, { title: 'Dune: Part Three', alt: [], date: '2026-12-18', big: true }];
  assert.deepEqual(cinemaBigOnly(dvd, wiki).map((x) => x.title), ['Desconocida', 'Avengers: Doomsday', 'Dune: Part Three']);
});

import { parseOriginalFilms, monthlyPlatformOriginals, pickListPages } from '../www/js/estrenos.js';
const NFX = `== Feature films ==
{| class="wikitable sortable"
! Title !! Release date !! Genre !! Runtime !! Language
|-
| ''[[My Crazy Feminist Girlfriend]]'' || December 3, 2026 || Romantic drama || 1 h 38 min || Japanese
|-
| ''[[Bad Day (2026 film)|Bad Day]]''
| {{dts|2026|12|11}}
| Action comedy
| 1 h 42 min
| English
|-
| ''Proxies''<ref>x</ref> || December 11, 2026 || Crime drama || 2 h 6 min || Spanish
|-
| ''[[An Open Field]]'' || December 1, 2026 || Documentary || 1 h 30 min || English
|-
| ''[[Anime Movie X]]'' || {{Start date|2026|12|20}} || Anime / Action || 1 h 50 min || Japanese
|-
| ''[[January Film]]'' || January 9, 2027 || Drama || 2 h || English
|}`;

test('parseOriginalFilms: título, fecha (texto o plantilla), género e idioma', () => {
  const r = parseOriginalFilms(NFX);
  assert.deepEqual(r.map((x) => [x.title, x.date, x.language]), [
    ['My Crazy Feminist Girlfriend', '2026-12-03', 'Japanese'], ['Bad Day', '2026-12-11', 'English'], ['Proxies', '2026-12-11', 'Spanish'],
    ['An Open Field', '2026-12-01', 'English'], ['Anime Movie X', '2026-12-20', 'Japanese'], ['January Film', '2027-01-09', 'English']]);
  assert.equal(r[3].documentary, true);
  assert.equal(r[4].anime, true);
});

test('pickListPages: la lista que cubre el año («since 2026», del año o la general)', () => {
  const titles = ['List of Netflix original films (2015–2017)', 'List of Netflix original films (since 2025)', 'List of Netflix original films (since 2026)', 'List of Netflix original programming'];
  assert.deepEqual(pickListPages(titles, 'Netflix', 2026), ['List of Netflix original films (since 2026)']);
  assert.deepEqual(pickListPages(['List of Disney+ original films'], 'Disney+', 2026), ['List of Disney+ original films']);
  assert.deepEqual(pickListPages(['List of Hulu original films (2026)', 'List of Hulu original films (2025)'], 'Hulu', 2026), ['List of Hulu original films (2026)']);
});

test('monthlyPlatformOriginals: originales del mes, sin documentales, solo inglés/español/anime', async () => {
  const f = async (url) => {
    const u = decodeURIComponent(url);
    if (u.includes('list=search') && u.includes('Netflix')) return res({ query: { search: [{ title: 'List of Netflix original films (since 2026)' }] } });
    if (u.includes('list=search')) return res({ query: { search: [] } });
    if (u.includes('action=parse') && u.includes('List_of_Netflix_original_films_(since_2026)')) return res({ parse: { wikitext: NFX } });
    return res({});
  };
  const r = await monthlyPlatformOriginals(f, ['netflix'], NOW);
  assert.deepEqual(r.map((x) => [x.title, x.platform, x.date]), [['Bad Day', 'netflix', '2026-12-11'], ['Proxies', 'netflix', '2026-12-11'], ['Anime Movie X', 'netflix', '2026-12-20']]);
});

test('parseTheaterReleases / parseDigitalReleases toleran etiquetas anidadas y comillas simples', () => {
  const html = `<div class="week"><span>Week of</span> <span>December 18, 2026</span></div>
    <a href='/movies/11000/avengers-doomsday'><img src='/posters/110/A/Avengers-Doomsday-2026.jpg'></a>
    <a href='/movies/11000/avengers-doomsday' class="t"><span class="title">Avengers: Doomsday</span></a>`;
  const r = parseTheaterReleases(html);
  assert.deepEqual(r.map((x) => [x.title, x.date, x.poster]), [['Avengers: Doomsday', '2026-12-18', 'https://www.dvdsreleasedates.com/posters/110/A/Avengers-Doomsday-2026.jpg']]);
  const d = parseDigitalReleases(`<td class="reldate"><b>Tuesday</b> December 8, 2026</td><a href='/movies/2/b'><span>Nueva &amp; digital</span></a>`);
  assert.deepEqual(d.map((x) => [x.title, x.date]), [['Nueva & digital', '2026-12-08']]);
});

test('monthRange con desplazamiento: el mes siguiente', () => {
  const r = monthRange(NOW, 1);
  assert.deepEqual([r.key, r.start, r.next, r.label], ['2027-01', '2027-01-01', '2027-02-01', 'enero de 2027']);
});

test('monthlySeries: fuera reality, documentales y concursos', async () => {
  const show = (id, name, type) => ({ id, name, language: 'English', type, genres: [], webChannel: { name: 'Netflix' }, image: null, externals: {} });
  const eps = [['Drama', 'Scripted'], ['Selling Sunset', 'Reality'], ['Docu', 'Documentary'], ['Quiz', 'Game Show'], ['Cartoon', 'Animation']]
    .map(([n, t], i) => ({ season: 1, number: 1, airdate: '2026-12-09', _embedded: { show: show(i + 1, n, t) } }));
  const f = async (url) => (url.includes('date=2026-12-09') && url.includes('/web?') ? res(eps) : res([]));
  assert.deepEqual((await monthlySeries(f, ['netflix'], NOW)).map((x) => x.title), ['Cartoon', 'Drama']);
});

import { monthlySwitchGames } from '../www/js/estrenos.js';
test('monthlySwitchGames: juegos de Switch (original) que salen este mes, del eShop', async () => {
  let asked = '';
  const f = async (url) => { asked = decodeURIComponent(url); return res({ response: { docs: [
    { fs_id: '1', title: 'Kirby Nuevo', dates_released_dts: ['2026-12-04T00:00:00Z'], image_url_sq_s: 'https://img/k.jpg', playable_on_txt: ['HAC', 'BEE'] },
    { fs_id: '2', title: 'Solo Switch 2', dates_released_dts: ['2026-12-05T00:00:00Z'], playable_on_txt: ['BEE'] },
    { fs_id: '3', title: 'Enero', dates_released_dts: ['2027-01-02T00:00:00Z'], playable_on_txt: ['HAC'] },
    { fs_id: '1', title: 'Kirby Nuevo', dates_released_dts: ['2026-12-04T00:00:00Z'], playable_on_txt: ['HAC'] }] } }); };
  const r = await monthlySwitchGames(f, NOW);
  assert.match(asked, /playable_on_txt:"?HAC/);
  assert.match(asked, /dates_released_dts:\[2026-12-01T00:00:00Z TO 2027-01-01T00:00:00Z/);
  assert.deepEqual(r.map((x) => [x.title, x.date, x.kind, x.poster]), [['Kirby Nuevo', '2026-12-04', 'game', 'https://img/k.jpg']]);
});

test('monthlySeries: una serie muy popular en otro idioma sí sale (Maxton Hall, alemán)', async () => {
  const show = (id, name, lang, weight) => ({ id, name, language: lang, type: 'Scripted', weight, genres: [], webChannel: { name: 'Prime Video' }, image: null, externals: {} });
  const eps = [{ season: 3, number: 1, airdate: '2026-12-05', _embedded: { show: show(1, 'Maxton Hall', 'German', 97) } },
    { season: 1, number: 1, airdate: '2026-12-05', _embedded: { show: show(2, 'Serie polaca', 'Polish', 40) } }];
  const f = async (url) => (url.includes('date=2026-12-05') && url.includes('/web?') ? res(eps) : res([]));
  assert.deepEqual((await monthlySeries(f, ['prime'], NOW)).map((x) => x.title), ['Maxton Hall']);
});

test('monthlySeries: los días recientes se vuelven a pedir (TVMaze añade episodios tarde)', async () => {
  const show = { id: 7, name: 'Nueva', language: 'English', type: 'Scripted', weight: 80, genres: [], webChannel: { name: 'Netflix' }, image: null, externals: {} };
  const cache = {};
  let late = false;
  const f = async (url) => (url.includes('date=2026-12-03') && url.includes('/web?') && late ? res([{ season: 1, number: 1, airdate: '2026-12-03', _embedded: { show } }]) : res([]));
  assert.deepEqual(await monthlySeries(f, ['netflix'], NOW, cache), []);
  late = true;
  // Un día después: el 3 de diciembre fue hace menos de 10 días, se vuelve a pedir y aparece.
  assert.deepEqual((await monthlySeries(f, ['netflix'], NOW + 86400000, cache)).map((x) => x.title), ['Nueva']);
});
