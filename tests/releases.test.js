import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDigitalReleases, digitalDateFromText, releaseInfo, newEpisodes, sagaMissing } from '../www/js/releases.js';

const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
function fake(routes) {
  const f = async (url, opts) => { f.calls.push(url); const r = routes[url]; return typeof r === 'function' ? r(opts) : r ?? res(null, 404); };
  f.calls = [];
  return f;
}
const W = 'https://www.wikidata.org/w/api.php?';

const DVD_HTML = `<table><tr><td class="reldate">Tuesday December 1, 2026 <span>(this week)</span></td></tr>
<tr><td><a href="https://www.dvdsreleasedates.com/movies/12536/practical-magic-2"><img alt="Practical Magic 2"></a></td>
<td><a class="title" href="https://www.dvdsreleasedates.com/movies/12536/practical-magic-2">Practical Magic 2</a></td></tr>
<tr><td class="reldate">Tuesday December 8, 2026</td></tr>
<tr><td><a href="/movies/11000/avengers-doomsday">Avengers: Doomsday</a></td></tr></table>`;

test('parseDigitalReleases: fechas y títulos de la página de estrenos digitales', () => {
  assert.deepEqual(parseDigitalReleases(DVD_HTML), [
    { title: 'Practical Magic 2', date: '2026-12-01', url: 'https://www.dvdsreleasedates.com/movies/12536/practical-magic-2' },
    { title: 'Avengers: Doomsday', date: '2026-12-08', url: 'https://www.dvdsreleasedates.com/movies/11000/avengers-doomsday' },
  ]);
});

test('digitalDateFromText: la fecha digital que cuenta Wikipedia', () => {
  const t = 'The film premiered in Los Angeles. It was released in the United States on July 25, 2025. The film was released on digital platforms on September 23, 2025, followed by Blu-ray on November 4.';
  assert.equal(digitalDateFromText(t), '2025-09-23');
  assert.equal(digitalDateFromText('It was released for digital download on 1 July 2025.'), '2025-07-01');
  assert.equal(digitalDateFromText('It will be released in theaters on December 18, 2026.'), null);
});

test('releaseInfo: cines desde Wikidata, digital confirmada por DVDsReleaseDates', async () => {
  const f = fake({
    [`${W}action=query&list=search&srsearch=haswbstatement%3AP345%3Dtt21357150&srlimit=1&format=json&origin=*`]: res({ query: { search: [{ title: 'Q1' }] } }),
    [`${W}action=wbgetclaims&entity=Q1&property=P577&format=json&origin=*`]: res({ claims: { P577: [
      { mainsnak: { datavalue: { value: { time: '+2026-12-18T00:00:00Z' } } } }, { mainsnak: { datavalue: { value: { time: '+2026-12-16T00:00:00Z' } } } }] } }),
    [`${W}action=wbgetentities&ids=Q1&props=sitelinks&sitefilter=enwiki&format=json&origin=*`]: res({ entities: { Q1: { sitelinks: { enwiki: { title: 'Avengers: Doomsday' } } } } }),
  });
  const w = { id: 'w1', title: 'Avengers: Doomsday', alt: [], year: 2026, kind: 'movie', imdb: 'tt21357150' };
  const r = await releaseInfo(w, f, { digitalList: parseDigitalReleases(DVD_HTML) });
  assert.equal(r.theater, '2026-12-16');
  assert.deepEqual([r.digital, r.digitalSource, r.digitalConfirmed, r.enwiki], ['2026-12-08', 'DVDsReleaseDates', true, 'Avengers: Doomsday']);
});

test('releaseInfo: sin fecha confirmada, estimación de 60 días tras el cine', async () => {
  const f = fake({
    [`${W}action=query&list=search&srsearch=haswbstatement%3AP345%3Dtt2&srlimit=1&format=json&origin=*`]: res({ query: { search: [{ title: 'Q2' }] } }),
    [`${W}action=wbgetclaims&entity=Q2&property=P577&format=json&origin=*`]: res({ claims: { P577: [{ mainsnak: { datavalue: { value: { time: '+2027-03-05T00:00:00Z' } } } }] } }),
    [`${W}action=wbgetentities&ids=Q2&props=sitelinks&sitefilter=enwiki&format=json&origin=*`]: res({ entities: { Q2: { sitelinks: { enwiki: { title: 'X (film)' } } } } }),
    'https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=X%20(film)&format=json&origin=*': res({ query: { pages: { 1: { extract: 'It will be released in theaters on March 5, 2027.' } } } }),
  });
  const r = await releaseInfo({ id: 'w2', title: 'X', alt: [], year: 2027, kind: 'movie', imdb: 'tt2' }, f, { digitalList: [] });
  assert.deepEqual([r.theater, r.digital, r.digitalConfirmed, r.digitalSource], ['2027-03-05', '2027-05-04', false, 'estimada']);
});

test('newEpisodes: episodios ya emitidos que no están en el listado y el próximo', async () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const f = fake({ 'https://api.tvmaze.com/shows/42?embed%5B%5D=episodes&embed%5B%5D=nextepisode': res({ id: 42, status: 'Running', _embedded: {
    episodes: [
      { season: 1, number: 1, airstamp: '2026-01-01T00:00:00Z' }, { season: 1, number: 2, airstamp: '2026-01-08T00:00:00Z' },
      { season: 2, number: 1, airstamp: '2026-11-20T00:00:00Z' }, { season: 2, number: 2, airstamp: '2026-11-27T00:00:00Z' },
      { season: 2, number: 3, airstamp: '2026-12-11T00:00:00Z' }],
    nextepisode: { season: 2, number: 3, name: 'Tres', airdate: '2026-12-11' } } }) });
  const item = { kind: 'series', title: 'Show', seasons: [{ number: 1, ranges: ['1-2'], episodes: 2 }, { number: 2, ranges: ['1'], episodes: 1 }] };
  const r = await newEpisodes(item, { source: 'tvmaze', id: 42 }, f, now);
  assert.deepEqual(r, { tvmaze: 42, running: true, aired: 4, newCount: 1, newList: ['T2E2'], next: { season: 2, number: 3, name: 'Tres', date: '2026-12-11' } });
});

test('sagaMissing: películas de la saga que no tienes (Wikidata)', async () => {
  const f = fake({
    [`${W}action=wbsearchentities&search=Shrek&language=es&uselang=es&type=item&limit=7&format=json&origin=*`]: res({ search: [
      { id: 'Q10', label: 'Shrek', description: 'película de 2001' }, { id: 'Q11', label: 'Shrek', description: 'serie de películas de DreamWorks' }] }),
    'SPARQL:Q11': res({ results: { bindings: [
      { f: { value: 'http://www.wikidata.org/entity/Q10' }, fLabel: { value: 'Shrek' }, date: { value: '2001-05-18T00:00:00Z' }, imdb: { value: 'tt0126029' } },
      { f: { value: 'http://www.wikidata.org/entity/Q12' }, fLabel: { value: 'Shrek 2' }, date: { value: '2004-05-19T00:00:00Z' }, imdb: { value: 'tt0298148' } },
      { f: { value: 'http://www.wikidata.org/entity/Q13' }, fLabel: { value: 'Shrek 5' }, date: { value: '2027-06-30T00:00:00Z' }, imdb: { value: 'tt999' } }] } }),
  });
  const sparqlRouted = async (url, o) => (url.startsWith('https://query.wikidata.org/sparql?') ? f(`SPARQL:${/wd%3A(Q\d+)/.exec(url)?.[1]}`, o) : f(url, o));
  const owned = [{ title: 'Shrek', year: 2001 }];
  const r = await sagaMissing('Shrek', owned, sparqlRouted, Date.parse('2026-12-06'));
  assert.deepEqual(r.map((m) => [m.title, m.year, m.imdb, m.upcoming]), [['Shrek 2', 2004, 'tt0298148', false], ['Shrek 5', 2027, 'tt999', true]]);
});

import { releaseText, fmtDate } from '../www/js/releases.js';
test('fmtDate y releaseText: líneas cortas en español', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(fmtDate('2026-12-08'), '8 dic 2026');
  assert.equal(releaseText({ theater: '2026-12-16', digital: '2027-02-14', digitalConfirmed: false, digitalSource: 'estimada' }, now), 'En cines 16 dic 2026 · digital ~14 feb 2027 (estimada)');
  assert.equal(releaseText({ theater: '2025-07-25', digital: '2026-12-08', digitalConfirmed: true }, now), 'Digital el 8 dic 2026 (confirmada)');
  assert.equal(releaseText({ theater: '2025-07-25', digital: '2025-09-23', digitalConfirmed: true }, now), 'Ya disponible en digital desde 23 sept 2025');
  assert.equal(releaseText({ theater: null, digital: null }, now), '');
});
