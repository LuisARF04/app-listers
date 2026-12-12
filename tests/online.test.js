import test from 'node:test';
import assert from 'node:assert/strict';
import { searchOnline, wantedFromResult, applyWanted, markOwned, ownedSeasons } from '../www/js/online.js';

const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
function fake(routes) {
  const f = async (url, opts) => { f.calls.push(url); const r = routes[url]; return typeof r === 'function' ? r(opts) : r ?? res(null, 404); };
  f.calls = [];
  return f;
}
const WD = 'https://www.wikidata.org/w/api.php?';

test('searchOnline: IMDb (con tipo) + puente en español, sin duplicados', async () => {
  const f = fake({
    'https://v3.sg.media-imdb.com/suggestion/x/Avengers%20Doomsday.json': res({ d: [
      { id: 'tt21357150', l: 'Avengers: Doomsday', y: 2026, qid: 'movie', i: { imageUrl: 'https://m/AD._V1_.jpg' } },
      { id: 'nm0000375', l: 'Robert Downey Jr.' },
      { id: 'tt999', l: 'Avengers Assemble', y: 2010, qid: 'tvSeries', i: { imageUrl: 'https://m/AA._V1_.jpg' } }] }),
    [`${WD}action=wbsearchentities&search=Avengers%20Doomsday&language=es&uselang=es&type=item&limit=7&format=json&origin=*`]: res({ search: [
      { id: 'Q1', label: 'Avengers: Doomsday', description: 'película de 2026' }] }),
    [`${WD}action=wbgetclaims&entity=Q1&property=P345&format=json&origin=*`]: res({ claims: { P345: [{ mainsnak: { datavalue: { value: 'tt21357150' } } }] } }),
  });
  const r = await searchOnline('Avengers Doomsday', 'all', f);
  assert.deepEqual(r.map((x) => [x.title, x.year, x.type, x.imdb]), [
    ['Avengers: Doomsday', 2026, 'movie', 'tt21357150'],
    ['Avengers Assemble', 2010, 'series', 'tt999'],
  ]);
  assert.equal(r[0].poster, 'https://m/AD._V1_QL80_UX500_.jpg');
});

test('searchOnline: un título en español que IMDb no entiende llega por Wikidata', async () => {
  const f = fake({
    [`${WD}action=wbsearchentities&search=La%20Propuesta&language=es&uselang=es&type=item&limit=7&format=json&origin=*`]: res({ search: [
      { id: 'Q5', label: 'La propuesta', description: 'película de 2009 dirigida por Anne Fletcher' }] }),
    [`${WD}action=wbgetclaims&entity=Q5&property=P345&format=json&origin=*`]: res({ claims: { P345: [{ mainsnak: { datavalue: { value: 'tt1041829' } } }] } }),
    'https://v3.sg.media-imdb.com/suggestion/x/tt1041829.json': res({ d: [{ id: 'tt1041829', l: 'The Proposal', y: 2009, qid: 'movie', i: { imageUrl: 'https://m/P._V1_.jpg' } }] }),
  });
  const [x] = await searchOnline('La Propuesta', 'movie', f);
  assert.deepEqual([x.title, x.year, x.type, x.imdb], ['La propuesta', 2009, 'movie', 'tt1041829']);
});

test('searchOnline: animes por AniList', async () => {
  const f = fake({ 'https://graphql.anilist.co': res({ data: { Page: { media: [{ id: 5, title: { english: 'Frieren', romaji: 'Sousou no Frieren' }, startDate: { year: 2023 }, coverImage: { large: 'https://a/f.jpg' } }] } } }) });
  const [x] = await searchOnline('Frieren', 'anime', f);
  assert.deepEqual([x.title, x.type, x.anilist, x.poster], ['Frieren', 'anime', 5, 'https://a/f.jpg']);
});

test('wantedFromResult y applyWanted: aparece en su colección y carpeta, y en colecciones nuevas', () => {
  const w1 = wantedFromResult({ key: 'imdb:tt1', title: 'Avengers: Doomsday', year: 2026, type: 'movie', imdb: 'tt1', poster: 'P' }, { collection: 'marvel', path: ['Por descargar'] });
  assert.deepEqual([w1.id, w1.kind, w1.collection, w1.path], ['w-imdb-tt1', 'movie', 'marvel', ['Por descargar']]);
  const w2 = wantedFromResult({ key: 'anilist:5', title: 'Frieren', year: 2023, type: 'anime', anilist: 5 }, { collection: 'c-ver-luego', path: [] });
  const cols = applyWanted({ marvel: { meta: {}, items: [{ id: 'x', title: 'Thor' }] } }, [w1, w2]);
  assert.deepEqual(cols.marvel.items.map((i) => i.title), ['Thor', 'Avengers: Doomsday']);
  assert.equal(cols.marvel.items[1].status, 'wanted');
  assert.equal(cols.marvel.items[1].group, 'Por descargar');
  assert.deepEqual(cols['c-ver-luego'].items.map((i) => [i.title, i.kind]), [['Frieren', 'series']]);
});

test('markOwned: lo que estaba por descargar y ya aparece en un listado', () => {
  const wanted = [
    { id: 'w1', title: 'Avengers: Doomsday', year: 2026, kind: 'movie' },
    { id: 'w2', title: 'La Propuesta', year: 2009, kind: 'movie', alt: ['The Proposal'] },
    { id: 'w3', title: 'Frieren', year: 2023, kind: 'series' },
  ];
  const items = [
    { id: 'a', title: 'Avengers Doomsday', year: 2026, kind: 'movie' },
    { id: 'b', title: 'The Proposal', year: 2009, kind: 'movie' },
    { id: 'c', title: 'Frieren', year: 2015, kind: 'series' },
  ];
  const { owned, remaining } = markOwned(wanted, items);
  assert.deepEqual(owned.map((o) => [o.wanted.id, o.item.id]), [['w1', 'a'], ['w2', 'b']]);
  assert.deepEqual(remaining.map((w) => w.id), ['w3'], 'otro año: no es el mismo');
});

import { switchLocalSearch } from '../www/js/online.js';
test('switchLocalSearch: busca juegos de Switch en el catálogo incluido, sin internet', async () => {
  const data = { '0100A': ['Mario Kart 8 Deluxe', 'h1', 2017], '0100B': ['Super Mario Odyssey', 'h2', 2017], '0100C': ['Zelda', 'h3', 2017] };
  const f = async () => ({ ok: true, status: 200, json: async () => data });
  const r = await switchLocalSearch('mario', f);
  assert.deepEqual(r.map((x) => [x.title, x.type, x.poster]), [
    ['Mario Kart 8 Deluxe', 'game', 'https://img-eshop.cdn.nintendo.net/i/h1.jpg'], ['Super Mario Odyssey', 'game', 'https://img-eshop.cdn.nintendo.net/i/h2.jpg']]);
});

test('markOwned: «The» no basta para ser el mismo título (The Gallerist no es The Drama)', () => {
  const items = [{ id: 'p:1', kind: 'movie', title: 'The Drama', year: 2026 }];
  for (const title of ['The Gallerist', 'The Twin']) {
    assert.equal(markOwned([{ id: 'w', kind: 'movie', title, alt: [], year: 2026 }], items).owned.length, 0, title);
  }
  assert.equal(markOwned([{ id: 'w', kind: 'movie', title: 'Drama', alt: [], year: 2026 }], items).owned.length, 1, 'sin el artículo sí es el mismo');
  assert.equal(markOwned([{ id: 'w', kind: 'movie', title: 'Spider-Man: No Way Home', alt: [], year: 2021 }], [{ id: 'm', kind: 'movie', title: 'Spider-Man - No Way Home', year: 2021 }]).owned.length, 1);
});

test('markOwned: temporada nueva de una serie que tienes → no la tienes; las que ya tienes, sí', () => {
  const items = [{ id: 's:1', kind: 'series', title: 'The Bear', year: 2022, seasons: [{ number: 1 }, { number: 2 }] }];
  assert.equal(markOwned([{ id: 'w', kind: 'series', title: 'The Bear', alt: [], year: 2022, season: 3 }], items).owned.length, 0);
  assert.equal(markOwned([{ id: 'w', kind: 'series', title: 'The Bear', alt: [], year: 2022, season: 2 }], items).owned.length, 1);
  assert.deepEqual(ownedSeasons({ kind: 'series', title: 'The Bear', alt: [], year: 2022 }, items), [1, 2]);
  assert.equal(ownedSeasons({ kind: 'series', title: 'Otra', alt: [], year: 2022 }, items), null);
});

test('wantedFromResult: una temporada va aparte (su propio id) y se ve con su número', () => {
  const w = wantedFromResult({ key: 'tvmaze:1', title: 'The Bear', type: 'series', year: 2022, season: 3 }, { collection: 'series', path: [], season: true });
  assert.equal(w.season, 3);
  assert.equal(w.id, 'w-tvmaze-1-t3');
  const it = applyWanted({}, [w]).series.items[0];
  assert.equal(it.title, 'The Bear – Temporada 3');
});
