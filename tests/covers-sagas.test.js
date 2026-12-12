import test from 'node:test';
import assert from 'node:assert/strict';
import { findCoverUrl, searchTitles, _resetLocalCache } from '../www/js/covers.js';

const res = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const fake = (handler) => { const f = async (url, o) => { f.calls.push(url); return handler(decodeURIComponent(url), o) ?? res(null, 404); }; f.calls = []; return f; };
const movie = (title, year, path, alt) => ({ id: 'x', kind: 'movie', collection: 'peliculas', title, year, path, altTitle: alt });

test('searchTitles: sin «Movie 01», sin fansub y secuela con subtítulo', () => {
  assert.deepEqual(searchTitles('Detective Conan Movie 01: The Time-Bombed Skyscraper'), ['Detective Conan: The Time-Bombed Skyscraper', 'Detective Conan Movie 1']);
  assert.deepEqual(searchTitles('Detective Conan Movie 28 - El recuerdo del hombre de un solo ojo'), ['Detective Conan: El recuerdo del hombre de un solo ojo', 'Detective Conan Movie 28']);
  assert.deepEqual(searchTitles('Misión Imposible 4 Protocolo Fantasma'), ['Misión Imposible: Protocolo Fantasma', 'Misión Imposible 4']);
  assert.deepEqual(searchTitles('Misión Imposible 2'), []);
  assert.deepEqual(searchTitles('Película 8 Apotoxin Fansub'), []);
});

test('Detective Conan: encuentra la carátula buscando sin «Movie 01»', async () => {
  _resetLocalCache();
  const f = fake((u) => (u.includes('media-imdb.com/suggestion/x/Detective Conan: The Time-Bombed Skyscraper')
    ? res({ d: [{ id: 'tt0131925', l: 'Detective Conan: The Time Bombed Skyscraper', y: 1997, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/conan1._V1_.jpg' } }] })
    : res({})));
  const r = await findCoverUrl(movie('Detective Conan Movie 01: The Time-Bombed Skyscraper', 1997, ['Sagas', 'Detective Conan'], 'Película 8 Apotoxin Fansub'), f);
  assert.match(r?.url ?? '', /conan1/);
});

test('saga: películas de la carpeta por su año dentro de la saga de Wikidata', async () => {
  _resetLocalCache();
  const f = fake((u) => {
    if (u.includes('wbsearchentities') && u.includes('search=Misión Imposible&')) return res({ search: [{ id: 'Q1', label: 'Misión imposible', description: 'serie de películas' }] });
    if (u.startsWith('https://query.wikidata.org/sparql')) return res({ results: { bindings: [
      { f: { value: 'http://www.wikidata.org/entity/Q2' }, fLabel: { value: 'Misión imposible: protocolo fantasma' }, date: { value: '2011-12-07T00:00:00Z' }, imdb: { value: 'tt1229238' } },
      { f: { value: 'http://www.wikidata.org/entity/Q3' }, fLabel: { value: 'Misión imposible: nación secreta' }, date: { value: '2015-07-23T00:00:00Z' }, imdb: { value: 'tt2381249' } }] } });
    if (u.includes('media-imdb.com/suggestion/x/tt1229238')) return res({ d: [{ id: 'tt1229238', l: 'Mission: Impossible - Ghost Protocol', y: 2011, i: { imageUrl: 'https://m.media-amazon.com/images/M/ghost._V1_.jpg' } }] });
    return res({});
  });
  const r = await findCoverUrl(movie('Misión Imposible 4 Protocolo Fantasma', 2011, ['Sagas', 'Misión Imposible']), f);
  assert.match(r?.url ?? '', /ghost/);
});

test('programas: web oficial conocida → icono con alternativas', async () => {
  _resetLocalCache();
  const f = fake((u) => (u.endsWith('icon-slugs.json') ? res(['telegram']) : res({})));
  const r = await findCoverUrl({ id: 'p', kind: 'program', collection: 'programas', title: 'IDM 6.43.2', path: [] }, f);
  assert.equal(r?.url, 'https://www.internetdownloadmanager.com/apple-touch-icon.png');
  assert.deepEqual(r?.alts, ['https://icon.horse/icon/internetdownloadmanager.com', 'https://icons.duckduckgo.com/ip3/internetdownloadmanager.com.ico']);
});

test('películas anime (Detective Conan): AniList conoce «Movie 01» con su año', async () => {
  _resetLocalCache();
  const f = fake((u, o) => (u === 'https://graphql.anilist.co' && JSON.parse(o.body).variables.s.startsWith('Detective Conan Movie 01')
    ? res({ data: { Page: { media: [{ id: 779, title: { english: 'Detective Conan Movie 01: The Time Bombed Skyscraper', romaji: 'Meitantei Conan: Tokei Jikake no Matenrou' }, startDate: { year: 1997 }, coverImage: { large: 'https://s4.anilist.co/conan1.jpg' } }] } } })
    : res({})));
  const r = await findCoverUrl(movie('Detective Conan Movie 01: The Time-Bombed Skyscraper', 1997, ['Sagas', 'Detective Conan']), f);
  assert.equal(r?.url, 'https://s4.anilist.co/conan1.jpg');
});

test('Conan 26: con subtítulo en español, se busca por número y solo vale esa misma película', async () => {
  _resetLocalCache();
  const f = fake((u, o) => {
    if (u !== 'https://graphql.anilist.co') return res({});
    const s = JSON.parse(o.body).variables.s;
    if (s !== 'Detective Conan Movie 26') return res({ data: { Page: { media: [] } } });
    return res({ data: { Page: { media: [
      { id: 2, title: { english: 'Detective Conan Movie 02: The Fourteenth Target' }, startDate: { year: 2023 }, coverImage: { large: 'https://s4.anilist.co/c2.jpg' } },
      { id: 26, title: { english: 'Detective Conan Movie 26: Black Iron Submarine' }, startDate: { year: 2023 }, coverImage: { large: 'https://s4.anilist.co/c26.jpg' } }] } } });
  });
  const r = await findCoverUrl(movie('Detective Conan Movie 26: El Submarino de Hierro Negro', 2023, ['Sagas', 'Detective Conan']), f);
  assert.equal(r?.url, 'https://s4.anilist.co/c26.jpg');
});

test('Programas: un archivo suelto en la carpeta Programas cuenta como programa (busca icono)', async () => {
  const { buildCatalogFromTexts } = await import('../www/js/catalog.js');
  const lst = 'File name    Size\n-----    -----\npsiphon3.zip    10,210,569\n';
  const cat = buildCatalogFromTexts([lst], 'programas');
  const it = (cat.items ?? cat).find((i) => /psiphon/i.test(i.title));
  assert.equal(it?.kind, 'program');
});

test('películas: IMDb antes que AniList aunque AniList acierte con el título original', async () => {
  _resetLocalCache();
  const f = fake((u, o) => {
    if (u === 'https://graphql.anilist.co') return res({ data: { Page: { media: [{ id: 26, title: { english: 'Detective Conan Movie 26: Black Iron Submarine' }, startDate: { year: 2023 }, coverImage: { large: 'https://s4.anilist.co/c26.jpg' } }] } } });
    if (u.includes('media-imdb.com/suggestion/x/Detective%20Conan%202023') || u.includes('media-imdb.com/suggestion/x/Detective Conan 2023'))
      return res({ d: [{ id: 'tt1', l: 'Detective Conan: Black Iron Submarine', y: 2023, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/c26._V1_.jpg' } },
        { id: 'tt2', l: 'Detective Conan', y: 1996, qid: 'tvSeries', i: { imageUrl: 'https://m.media-amazon.com/images/M/serie._V1_.jpg' } }] });
    return res({}, 404);
  });
  const r = await findCoverUrl(movie('Detective Conan Movie 26: El Submarino de Hierro Negro', 2023, ['Sagas', 'Detective Conan']), f);
  assert.match(r?.url ?? '', /c26\._V1_/);
});

test('«Movie N» en IMDb: si ese año hay dos películas de la franquicia, no adivina', async () => {
  _resetLocalCache();
  const f = fake((u) => (u.includes('media-imdb.com/suggestion/x/')
    ? res({ d: [{ id: 'tt1', l: 'Detective Conan: A', y: 2023, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/a._V1_.jpg' } },
      { id: 'tt3', l: 'Detective Conan: B', y: 2023, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/b._V1_.jpg' } }] })
    : res({}, 404)));
  const r = await findCoverUrl(movie('Detective Conan Movie 26: El Submarino de Hierro Negro', 2023, ['Sagas', 'Detective Conan']), f);
  assert.equal(r, null);
});

test('película con título en español: si nada cuadra por nombre, vale el primero de IMDb con el mismo año', async () => {
  _resetLocalCache();
  const f = fake((u) => (u.includes('media-imdb.com/suggestion/x/')
    ? res({ d: [{ id: 'tt9', l: 'Ballerina', y: 2025, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/bal._V1_.jpg' } }] })
    : res({}, 404)));
  const r = await findCoverUrl(movie('Bailarina: Del universo de John Wick', 2025, ['Peliculas']), f);
  assert.match(r?.url ?? '', /bal\._V1_/);
  assert.equal(r?.source, 'imdb-year');
});

test('IMDb por año: si el primero es de otro año, no adivina', async () => {
  _resetLocalCache();
  const f = fake((u) => (u.includes('media-imdb.com/suggestion/x/')
    ? res({ d: [{ id: 'tt9', l: 'Otra cosa', y: 2019, qid: 'movie', i: { imageUrl: 'https://m.media-amazon.com/images/M/x._V1_.jpg' } }] })
    : res({}, 404)));
  assert.equal(await findCoverUrl(movie('Bailarina', 2025, ['Peliculas']), f), null);
});
