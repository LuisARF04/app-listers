import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchDetails, seasonEpisodes, createDetailsQueue, refFromCover } from '../www/js/details.js';
import { createStore, memoryAdapter } from '../www/js/store.js';

const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
function fake(routes) {
  const f = async (url, opts) => { f.calls.push(url); const r = routes[url]; return typeof r === 'function' ? r(opts) : r ?? res(null, 404); };
  f.calls = [];
  return f;
}
const ES = 'https://es.wikipedia.org/api/rest_v1/page/summary/';
const EN = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const W = 'https://www.wikidata.org/w/api.php?';
const it = (o) => ({ id: `${o.collection}:${o.title}`, kind: 'movie', year: null, seasons: [], ...o });

test('película: sinopsis en español de Wikipedia y datos de Wikidata (dirección, reparto, duración)', async () => {
  const f = fake({
    [ES + 'Iron_Man_(pel%C3%ADcula_de_2008)']: res({ type: 'standard', title: 'Iron Man (película de 2008)', description: 'película de 2008', extract: 'Tony Stark construye una armadura.', wikibase_item: 'Q192724' }),
    [`${W}action=wbgetentities&ids=Q192724&props=claims%7Cdescriptions%7Csitelinks&languages=es%7Cen&format=json&origin=*`]: res({ entities: { Q192724: { claims: {
      P57: [{ mainsnak: { datavalue: { value: { id: 'Q1' } } } }],
      P161: [{ mainsnak: { datavalue: { value: { id: 'Q2' } } } }],
      P136: [{ mainsnak: { datavalue: { value: { id: 'Q3' } } } }],
      P2047: [{ mainsnak: { datavalue: { value: { amount: '+126' } } } }],
    } } } }),
    [`${W}action=wbgetentities&ids=Q1%7CQ2%7CQ3&props=labels&languages=es%7Cen&format=json&origin=*`]: res({ entities: {
      Q1: { labels: { es: { value: 'Jon Favreau' } } }, Q2: { labels: { en: { value: 'Robert Downey Jr.' } } }, Q3: { labels: { es: { value: 'cine de superhéroes' } } } } }),
  });
  const d = await fetchDetails(it({ collection: 'marvel', title: 'Iron-Man', year: 2008 }), null, f);
  assert.equal(d.synopsis, 'Tony Stark construye una armadura.');
  assert.equal(d.synopsisLang, 'es');
  assert.deepEqual(d.genres, ['cine de superhéroes']);
  assert.deepEqual(d.facts, [['Dirección', 'Jon Favreau'], ['Reparto', 'Robert Downey Jr.'], ['Duración', '126 min']]);
  assert.deepEqual(d.sources, ['Wikipedia', 'Wikidata']);
});

test('Wikipedia: una página que no es del tipo correcto (p. ej. el personaje) no se usa', async () => {
  const f = fake({
    [ES + 'Iron_Man']: res({ type: 'standard', title: 'Iron Man', description: 'personaje de Marvel Comics', extract: 'Personaje.' }),
    [EN + 'Iron_Man_(film)']: res({ type: 'standard', title: 'Iron Man (film)', description: '2008 film', extract: 'English plot.' }),
  });
  const d = await fetchDetails(it({ collection: 'marvel', title: 'Iron Man' }), null, f);
  assert.equal(d.synopsis, 'English plot.');
  assert.equal(d.synopsisLang, 'en');
});

test('serie: TVMaze por la referencia de la carátula da episodios por temporada, cadena y estado', async () => {
  const f = fake({
    'https://api.tvmaze.com/shows/42?embed=episodes': res({ id: 42, name: 'Loki', premiered: '2021-06-09', summary: '<p>The <b>god</b> of mischief.</p>', genres: ['Drama', 'Fantasy'],
      network: null, webChannel: { name: 'Disney+' }, status: 'Ended', rating: { average: 8.1 },
      _embedded: { episodes: [{ season: 1, number: 1 }, { season: 1, number: 2 }, { season: 2, number: 1 }, { season: 2, number: null }] } }),
  });
  const d = await fetchDetails(it({ collection: 'marvel', title: 'Loki', kind: 'series' }), { source: 'tvmaze', id: 42 }, f);
  assert.equal(d.synopsis, 'The god of mischief.');
  assert.equal(d.synopsisLang, 'en');
  assert.deepEqual(d.episodes.bySeason, { 1: 2, 2: 1 });
  assert.deepEqual(d.facts.slice(0, 2), [['Cadena', 'Disney+'], ['Estado', 'Finalizada']]);
  assert.equal(d.score, 8.1);
});

test('anime: AniList da episodios totales, estudio y géneros', async () => {
  const f = fake({ 'https://graphql.anilist.co': res({ data: { Page: { media: [{ id: 7, title: { romaji: 'Black Clover', english: 'Black Clover' }, startDate: { year: 2017 },
    description: 'Asta wants to be <i>Wizard King</i>.', genres: ['Action'], episodes: 170, status: 'FINISHED', averageScore: 81, studios: { nodes: [{ name: 'Pierrot' }] } }] } } }) });
  const d = await fetchDetails(it({ collection: 'animes', title: 'Black Clover', kind: 'series', year: 2017 }), null, f);
  assert.equal(d.synopsis, 'Asta wants to be Wizard King.');
  assert.equal(d.episodes.total, 170);
  assert.deepEqual(d.facts, [['Estudio', 'Pierrot'], ['Estado', 'Finalizada'], ['Episodios', '170']]);
});

test('novela cubana: EcuRed da sinopsis, canal y capítulos', async () => {
  const E = 'https://www.ecured.cu/api.php?';
  const f = fake({
    [`${E}action=query&list=search&srsearch=Los%20Hijos%20de%20Pandora&srlimit=3&format=json&origin=*`]: res({ query: { search: [{ title: 'Los Hijos de Pandora' }] } }),
    [`${E}action=parse&page=Los%20Hijos%20de%20Pandora&prop=wikitext&format=json&origin=*`]: res({ parse: { wikitext: { '*':
      "{{Ficha de telenovela\n|canal = [[Cubavisión]]\n|num episodios = 50\n}}\n'''Los Hijos de Pandora'''. Es telenovela cubana.\n== Sinopsis ==\nEl fallecimiento de su madre cambia la vida de los hijos.<ref>x</ref>\n== Reparto ==\n* [[Paula Alí]]" } } }),
  });
  const d = await fetchDetails(it({ collection: 'novelas', title: 'Los Hijos de Pandora', kind: 'series', year: 2022 }), null, f);
  assert.equal(d.synopsis, 'El fallecimiento de su madre cambia la vida de los hijos.');
  assert.equal(d.synopsisLang, 'es');
  assert.deepEqual(d.facts, [['Canal', 'Cubavisión'], ['Capítulos', '50']]);
  assert.equal(d.episodes.total, 50);
});

test('programa: Wikidata da para qué sirve, desarrollador y web', async () => {
  const f = fake({
    [`${W}action=wbgetentities&ids=Q698&props=claims%7Cdescriptions%7Csitelinks&languages=es%7Cen&format=json&origin=*`]: res({ entities: { Q698: {
      descriptions: { es: { value: 'navegador web libre' } }, sitelinks: {},
      claims: { P178: [{ mainsnak: { datavalue: { value: { id: 'Q9' } } } }], P856: [{ mainsnak: { datavalue: { value: 'https://firefox.com' } } }] } } } }),
    [`${W}action=wbgetentities&ids=Q9&props=labels&languages=es%7Cen&format=json&origin=*`]: res({ entities: { Q9: { labels: { es: { value: 'Mozilla' } } } } }),
  });
  const d = await fetchDetails(it({ collection: 'programas', title: 'Firefox Setup 138', kind: 'program' }), { source: 'wikidata', id: 'Q698' }, f);
  assert.equal(d.synopsis, 'Navegador web libre.');
  assert.deepEqual(d.facts, [['Desarrollador', 'Mozilla'], ['Web', 'https://firefox.com']]);
});

test('todas las fuentes fallan → error (se reintenta); nada encontrado → ficha vacía', async () => {
  await assert.rejects(fetchDetails(it({ collection: 'marvel', title: 'X' }), null, async () => { throw new Error('offline'); }), /sin-fuentes/);
  const d = await fetchDetails(it({ collection: 'marvel', title: 'Nada' }), null, fake({}));
  assert.equal(d.empty, true);
});

test('seasonEpisodes: «10 de 12, faltan 11-12» solo cuando la numeración es clara', () => {
  const s = (ranges, episodes, number = 1) => ({ number, episodes, ranges });
  const det = { episodes: { bySeason: { 1: 12, 2: 10 }, total: null } };
  const serie = { collection: 'marvel', kind: 'series', seasons: [1, 2] };
  assert.deepEqual(seasonEpisodes(serie, s(['1-10'], 10), det), { have: 10, total: 12, missing: ['11-12'] });
  assert.deepEqual(seasonEpisodes(serie, s(['1-10'], 10, 2), det), { have: 10, total: 10, missing: [] });
  assert.deepEqual(seasonEpisodes(serie, s(['1-5', '30'], 6), det), { have: 6, total: 12, missing: null }, 'numeración absoluta: sin lista de faltantes');
  assert.equal(seasonEpisodes(serie, s(['1-3'], 3, 5), det), null, 'temporada sin dato');
  const anime = { collection: 'animes', kind: 'series', seasons: [1] };
  assert.deepEqual(seasonEpisodes(anime, s(['1-168'], 168, null), { episodes: { total: 170 } }), { have: 168, total: 170, missing: ['169-170'] });
  assert.equal(seasonEpisodes({ ...anime, seasons: [1, 2] }, s(['1-12'], 12), { episodes: { total: 170 } }), null, 'anime con varias temporadas: el total no se reparte');
});

test('refFromCover entiende carátulas automáticas y manuales', () => {
  assert.deepEqual(refFromCover({ source: 'tvmaze', ref: 42 }), { source: 'tvmaze', id: 42 });
  assert.deepEqual(refFromCover({ source: 'manual', ref: 'Q1', refSource: 'wikidata' }), { source: 'wikidata', id: 'Q1' });
  assert.equal(refFromCover({ source: 'manual' }), null);
});

test('la cola descarga fichas, no repite las guardadas y deja sin guardar si no hay conexión', async () => {
  const store = createStore(memoryAdapter());
  await store.setDetails('marvel:Ya', { synopsis: 'x' });
  const f = fake({ [EN + 'Nuevo_(film)']: res({ type: 'standard', title: 'Nuevo (film)', description: 'film', extract: 'Plot.' }) });
  const stored = [];
  const q = createDetailsQueue({ fetcher: f, store, onStored: (i) => stored.push(i.id) });
  q.enqueue([it({ collection: 'marvel', title: 'Ya' }), it({ collection: 'marvel', title: 'Nuevo' })]);
  await q.idle();
  assert.deepEqual(stored, ['marvel:Nuevo']);
  assert.equal((await store.getDetails('marvel:Nuevo')).synopsis, 'Plot.');
  const off = createDetailsQueue({ fetcher: async () => { throw new Error('x'); }, store });
  off.enqueue([it({ collection: 'marvel', title: 'Otro' })]);
  await off.idle();
  assert.equal(await store.getDetails('marvel:Otro'), null);
});

test('ficha: si no hay datos con el nombre de la carpeta, usa el del archivo', async () => {
  const f = fake({ [EN + 'The_Incredible_Hulk_(2008_film)']: res({ type: 'standard', title: 'The Incredible Hulk (2008 film)', description: '2008 film', extract: 'Bruce Banner.' }) });
  const d = await fetchDetails({ ...it({ collection: 'marvel', title: 'Hulk', year: 2008 }), altTitle: 'The Incredible Hulk' }, null, f);
  assert.equal(d.synopsis, 'Bruce Banner.');
});
