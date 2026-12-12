import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findOnPage, isBlocked, siteUrls, siteName, testSite } from '../www/js/sites.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/sites.json', import.meta.url)));

for (const c of fx.cases) {
  test(`sitios: ${c.item.title} (${c.item.year ?? 's/a'}, ${c.item.kind}) en ${c.page} → ${c.url ?? 'nada'}`, () => {
    const p = fx.pages[c.page];
    assert.equal(findOnPage(p.html, p.base, c.item)?.url ?? null, c.url);
  });
}

test('sitios: detecta la verificación de Cloudflare', () => {
  assert.equal(isBlocked(fx.pages.cf.html), true);
  assert.equal(isBlocked(fx.pages.latino.html), false);
});

test('sitios: portada y búsqueda de cada sitio', () => {
  assert.deepEqual(siteUrls('latinomegahd.net', 'Avengers: Doomsday'), { home: 'https://latinomegahd.net/', search: 'https://latinomegahd.net/?s=Avengers%3A%20Doomsday' });
  assert.deepEqual(siteUrls('https://www.descargatepelis.com/', 'Rocky'), { home: 'https://www.descargatepelis.com/', search: 'https://www.descargatepelis.com/?s=Rocky' });
  assert.deepEqual(siteUrls('https://x.com/buscar/{q}', 'La Odisea'), { home: 'https://x.com/', search: 'https://x.com/buscar/La%20Odisea' });
  assert.equal(siteName('https://www.descargatepelis.com/'), 'descargatepelis.com');
});

import { searchSites } from '../www/js/sites.js';
const page = (html, status = 200) => ({ ok: status === 200, status, text: async () => html });

test('sitios: buscar un título en todos, primero la portada y luego el buscador', async () => {
  const seen = [];
  const fetcher = async (u) => {
    seen.push(u);
    if (u === 'https://www.latinomegahd.net/') return page(fx.pages.latino.html);
    if (u === 'https://pelismkvhd.com/') return page('<a href="/x/">Otra cosa (2026)</a>');
    if (u.startsWith('https://pelismkvhd.com/?s=')) return page('<h2><a href="/2026/12/avengers-doomsday-2026-latino/">AVENGERS: DOOMSDAY (2026) WEB-DL 1080P</a></h2>');
    if (u.startsWith('https://cf.org/')) return page(fx.pages.cf.html);
    throw new Error('sin red');
  };
  const updates = [];
  const out = await searchSites(['https://www.latinomegahd.net/', 'https://pelismkvhd.com/', 'https://cf.org/', 'https://caido.net/'],
    { title: 'Avengers: Doomsday', alt: [], year: 2026, kind: 'movie' }, fetcher, (r) => updates.push(r.site));
  assert.deepEqual(out.map((r) => [r.status, r.url ?? r.why]), [
    ['found', 'https://www.latinomegahd.net/avengers-doomsday-2026-latino/'],
    ['found', 'https://pelismkvhd.com/2026/12/avengers-doomsday-2026-latino/'],
    ['error', 'pide verificar que eres humano'],
    ['error', 'no abre desde tu conexión'],
  ]);
  assert.equal(seen.filter((u) => u.startsWith('https://www.latinomegahd.net/?s=')).length, 0, 'si está en la portada no busca');
  assert.equal(updates.length, 4);
});

test('sitios: si no está ni en la portada ni en el buscador, dice que no está', async () => {
  const out = await searchSites(['https://pelismkvhd.com/'], { title: 'Nada', alt: [], year: 2026, kind: 'movie' }, async () => page('<a href="/y/">Otra (2026)</a>'));
  assert.equal(out[0].status, 'none');
});

import { wpSearchUrl, wpToHtml } from '../www/js/sites.js';
const WP = JSON.stringify([
  { id: 1, title: 'Avengers: Doomsday (2026) &#8211; Latino', url: 'https://lamovie.org/peliculas/avengers-doomsday-2026/', type: 'post', subtype: 'movies' },
  { id: 2, title: 'Avengers: Endgame (2019)', url: 'https://lamovie.org/peliculas/avengers-endgame/', type: 'post', subtype: 'movies' },
]);

test('sitios WordPress con JavaScript: la búsqueda de su API', () => {
  assert.equal(wpSearchUrl('https://lamovie.org/', 'Avengers: Doomsday'), 'https://lamovie.org/wp-json/wp/v2/search?search=Avengers%3A%20Doomsday&per_page=30');
  assert.equal(findOnPage(wpToHtml(WP), 'https://lamovie.org/', { title: 'Avengers: Doomsday', alt: [], year: 2026, kind: 'movie' })?.url, 'https://lamovie.org/peliculas/avengers-doomsday-2026/');
  assert.equal(wpToHtml('<html>no</html>'), '');
});

test('sitios: si la portada y la búsqueda vienen vacías, usa la API de WordPress', async () => {
  const fetcher = async (u) => (u.includes('/wp-json/') ? page(WP) : page('<html><head><title>La Movie</title></head><body><div id="app"></div></body></html>'));
  const [r] = await searchSites(['https://lamovie.org/'], { title: 'Avengers: Doomsday', alt: [], year: 2026, kind: 'movie' }, fetcher);
  assert.equal(r.url, 'https://lamovie.org/peliculas/avengers-doomsday-2026/');
  const t = await testSite('https://lamovie.org/', fetcher);
  assert.equal(t.ok, true);
  assert.equal(t.via, 'wp');
});

test('sitios: si el buscador normal falla, igual prueba la API de WordPress (lamovie)', async () => {
  const fetcher = async (u) => (u.includes('/wp-json/') ? page(WP) : u.includes('?s=') ? page('', 403) : page('<div id="app"></div>'));
  const [r] = await searchSites(['https://lamovie.org/'], { title: 'Avengers: Doomsday', alt: [], year: 2026, kind: 'movie' }, fetcher);
  assert.equal(r.status, 'found');
});

test('sitios: una temporada concreta necesita su número', () => {
  const html = '<a href="/maxton-hall-temporada-1/">Maxton Hall Temporada 1</a><a href="/maxton-hall-temporada-2/">Maxton Hall Temporada 2 (2025)</a>';
  assert.equal(findOnPage(html, 'https://x.com/', { title: 'Maxton Hall', alt: [], year: 2024, kind: 'series', season: 2 })?.url, 'https://x.com/maxton-hall-temporada-2/');
  assert.equal(findOnPage(html, 'https://x.com/', { title: 'Maxton Hall', alt: [], year: 2024, kind: 'series', season: 3 }), null);
  assert.equal(findOnPage('<a href="/b/">The Bear S03 1080p</a>', 'https://x.com/', { title: 'The Bear', alt: [], year: 2022, kind: 'series', season: 3 })?.url, 'https://x.com/b/');
});

import { apiToHtml } from '../www/js/sites.js';
const LAMOVIE = JSON.stringify({ error: false, data: { posts: [
  { title: 'Avengers: Infinity War (2018)', original_title: 'Avengers: Infinity War', slug: 'avengers-infinity-war-2018', type: 'movies' },
  { title: 'Maxton Hall: Un mundo entre nosotros (2024)', original_title: 'Maxton Hall - Die Welt Zwischen Uns', slug: 'maxton-hall-un-mundo-entre-nosotros-2024', type: 'tvshows' },
  { title: 'Naruto (2002)', original_title: 'ナルト', slug: 'naruto-2002', type: 'animes' },
] } });

test('sitios tipo lamovie: su API de búsqueda (/wp-api/v1/search) convertida en enlaces', () => {
  const html = apiToHtml(LAMOVIE);
  assert.equal(findOnPage(html, 'https://lamovie.org/', { title: 'Avengers: Infinity War', alt: [], year: 2018, kind: 'movie' })?.url, 'https://lamovie.org/peliculas/avengers-infinity-war-2018/');
  assert.equal(findOnPage(html, 'https://lamovie.org/', { title: 'Maxton Hall', alt: [], year: 2024, kind: 'series' })?.url, 'https://lamovie.org/series/maxton-hall-un-mundo-entre-nosotros-2024/');
  assert.equal(findOnPage(html, 'https://lamovie.org/', { title: 'Naruto', alt: [], year: 2002, kind: 'series' })?.url, 'https://lamovie.org/animes/naruto-2002/');
  assert.equal(apiToHtml('{"data":{}}'), '');
});

test('sitios: si no hay WordPress normal, prueba la API tipo lamovie', async () => {
  const fetcher = async (u) => (u.includes('/wp-api/v1/search') ? page(LAMOVIE) : u.includes('/wp-json/') ? page('', 404) : page('<div id="root"></div>'));
  const [r] = await searchSites(['https://lamovie.org/'], { title: 'Avengers: Infinity War', alt: [], year: 2018, kind: 'movie' }, fetcher);
  assert.equal(r.url, 'https://lamovie.org/peliculas/avengers-infinity-war-2018/');
  const t = await testSite('https://lamovie.org/', fetcher);
  assert.equal(t.ok, true);
});

import { searchQueries } from '../www/js/sites.js';
test('sitios: el buscador se usa sin signos (el de WordPress falla con «vs.») y, si no, con las primeras palabras', () => {
  assert.deepEqual(searchQueries('Coyote vs. Acme'), ['Coyote vs Acme', 'Coyote vs']);
  assert.deepEqual(searchQueries("He's All That"), ['Hes All That', 'Hes All']);
  assert.deepEqual(searchQueries('Avengers: Doomsday'), ['Avengers Doomsday']);
  assert.deepEqual(searchQueries('Dune'), ['Dune']);
});

test('sitios: «Coyote vs. Acme» se encuentra aunque el buscador del sitio no entienda el punto', async () => {
  const fetcher = async (u) => {
    const q = decodeURIComponent(u.split('?s=')[1] ?? '');
    if (u.includes('?s=') && q === 'Coyote vs Acme') return page('<a href="/coyote-vs-acme-2026-latino/">Coyote vs Acme (2026) Latino</a>');
    return page('<a href="/otra/">Otra (2026)</a>');
  };
  const [r] = await searchSites(['https://www.latinomegahd.net/'], { title: 'Coyote vs. Acme', alt: [], year: 2026, kind: 'movie' }, fetcher);
  assert.equal(r.url, 'https://www.latinomegahd.net/coyote-vs-acme-2026-latino/');
});
