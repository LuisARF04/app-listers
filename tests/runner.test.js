import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../www/runners/background.js', import.meta.url), 'utf8');
const res = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

function load(routes, now) {
  const handlers = {}, kv = {}, sent = [];
  const sandbox = {
    __NOW__: now, console,
    addEventListener: (e, h) => { handlers[e] = h; },
    CapacitorKV: { get: (k) => ({ value: kv[k] ?? null }), set: (k, v) => { kv[k] = v; } },
    CapacitorNotifications: { schedule: (list) => { sent.push(...list); } },
    fetch: async (url, o) => { const r = routes[url]; return typeof r === 'function' ? r(o) : r ?? res('', 404); },
  };
  vm.runInNewContext(SRC, sandbox);
  const fire = (e, args) => new Promise((ok, ko) => handlers[e](ok, ko, args));
  return { fire, sent, kv, sandbox };
}
const REL = 'https://api.github.com/repos/LuisARF04/app-listers/releases/latest';
const DIG = 'https://www.dvdsreleasedates.com/digital-releases/';

test('runner: avisa una sola vez de una versión nueva', async () => {
  const r = load({ [REL]: res({ tag_name: 'v1.1.6-80' }) }, Date.parse('2026-12-06T12:00:00Z'));
  await r.fire('sync', { version: '1.1.5', series: [], movies: [] });
  await r.fire('checkIn', {});
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 1);
  assert.match(r.sent[0].title, /Nueva versión de Lister/);
  assert.match(r.sent[0].body, /1\.1\.6/);
});

test('runner: episodio nuevo de una serie en emisión', async () => {
  const eps = [1, 2, 3, 4, 5].map((n) => ({ season: 2, number: n, airstamp: `2026-11-${10 + n}T00:00:00Z` }));
  const r = load({ [REL]: res({ tag_name: 'v1.1.5-1' }), 'https://api.tvmaze.com/shows/42/episodes': res(eps) }, Date.parse('2026-12-06T12:00:00Z'));
  await r.fire('sync', { version: '1.1.5', series: [{ id: 's1', title: 'Show', tvmaze: 42, aired: 4 }], movies: [] });
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 1);
  assert.match(r.sent[0].title, /Show/);
  assert.match(r.sent[0].body, /T2E5/);
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 1, 'no repite el mismo episodio');
});

test('runner: fecha digital confirmada y, después, ya disponible', async () => {
  const page = '<td class="reldate">Tuesday December 8, 2026</td><a href="https://www.dvdsreleasedates.com/movies/11000/avengers-doomsday">Avengers: Doomsday</a>';
  const routes = { [REL]: res({ tag_name: 'v1.1.5-1' }), [DIG]: res(page) };
  const r = load(routes, Date.parse('2026-12-06T12:00:00Z'));
  await r.fire('sync', { version: '1.1.5', series: [], movies: [{ id: 'w1', title: 'Avengers Doomsday', alt: [], digital: '2027-02-14', confirmed: false }] });
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 1);
  assert.match(r.sent[0].body, /8 dic 2026/);
  r.sandbox.__NOW__ = Date.parse('2026-12-09T12:00:00Z');
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 2);
  assert.match(r.sent[1].title, /Ya en digital/);
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 2);
});

test('runner: sin conexión no rompe ni avisa', async () => {
  const r = load({ [REL]: () => { throw new Error('offline'); } }, Date.now());
  await r.fire('sync', { version: '1.1.5', series: [{ id: 's', title: 'S', tvmaze: 1, aired: 1 }], movies: [{ id: 'm', title: 'M', digital: null }] });
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 0);
});

test('runner: notificación de prueba al momento, sin hora programada', async () => {
  const r = load({}, Date.parse('2026-12-07T05:00:00Z'));
  const out = await r.fire('test', {});
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].scheduleAt, undefined);
  assert.equal(out.ok, true);
});

test('runner: si la notificación falla no se da por enviada y se reintenta', async () => {
  const r = load({ [REL]: res({ tag_name: 'v1.2.0-1' }) }, Date.parse('2026-12-07T05:00:00Z'));
  let fail = true;
  r.sandbox.CapacitorNotifications.schedule = (list) => { if (fail) throw new Error('sin permiso'); r.sent.push(...list); };
  await r.fire('sync', { version: '1.1.8', series: [], movies: [] });
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 0);
  const st = await r.fire('status', {});
  assert.match(st.error, /sin permiso/);
  fail = false;
  await r.fire('checkIn', {});
  assert.equal(r.sent.length, 1, 'reintenta la de la versión nueva');
});

test('runner: pide a GitHub con User-Agent y guarda la última revisión', async () => {
  let opts = null;
  const r = load({ [REL]: (o) => { opts = o; return res({ tag_name: 'v1.1.8-1' }); } }, Date.parse('2026-12-07T05:00:00Z'));
  await r.fire('sync', { version: '1.1.8', series: [], movies: [] });
  await r.fire('checkIn', {});
  assert.ok(opts?.headers?.['User-Agent']);
  const st = await r.fire('status', {});
  assert.equal(typeof st.at, 'number');
  assert.equal(st.sent, 0);
});

test('runner: si fetch no acepta opciones, repite la petición sin ellas', async () => {
  const r = load({ [REL]: res({ tag_name: 'v1.3.0-1' }) }, Date.parse('2026-12-07T05:00:00Z'));
  const orig = r.sandbox.fetch;
  r.sandbox.fetch = async (url, o) => { if (o) throw new Error('Expected one argument'); return orig(url); };
  await r.fire('sync', { version: '1.1.9', series: [], movies: [] });
  const run = await r.fire('checkIn', {});
  assert.equal(run.error, null);
  assert.equal(r.sent.length, 1);
});
