import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findOnPage, isBlocked, siteUrls, siteName } from '../www/js/sites.js';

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
