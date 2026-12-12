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
