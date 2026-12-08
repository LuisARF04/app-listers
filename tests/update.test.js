import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, parseLatestRelease, checkForUpdate } from '../www/js/update.js';

const rel = (tag, assets) => ({ tag_name: tag, assets });
const apk = [{ name: 'Lister.apk', browser_download_url: 'https://x/Lister.apk' }];
const resp = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });

test('compareVersions compares numerically, not as text', () => {
  assert.equal(compareVersions('1.0.2', '1.0.1') > 0, true);
  assert.equal(compareVersions('1.0.10', '1.0.9') > 0, true);
  assert.equal(compareVersions('1.0.1', '1.0.1'), 0);
  assert.equal(compareVersions('1.1', '1.0.5') > 0, true);
  assert.equal(compareVersions('v2.0.0', '1.9.9') > 0, true);
});

test('parseLatestRelease finds version and the Lister.apk asset', () => {
  assert.deepEqual(parseLatestRelease(rel('v1.0.2', apk)), { version: '1.0.2', url: 'https://x/Lister.apk' });
  assert.equal(parseLatestRelease(rel('v1.0.2', [])), null);
  assert.equal(parseLatestRelease(null), null);
});

test('checkForUpdate: newer release is available', async () => {
  const f = async () => resp(rel('v1.0.2', apk));
  assert.deepEqual(await checkForUpdate('1.0.1', f), { available: true, version: '1.0.2', url: 'https://x/Lister.apk' });
});

test('checkForUpdate: same or older release is not an update', async () => {
  const f = async () => resp(rel('v1.0.1', apk));
  assert.deepEqual(await checkForUpdate('1.0.1', f), { available: false, version: '1.0.1' });
  assert.equal((await checkForUpdate('1.0.5', f)).available, false);
});

test('checkForUpdate: errors and bad answers report an error, never throw', async () => {
  assert.deepEqual(await checkForUpdate('1.0.1', async () => { throw new Error('offline'); }), { error: 'sin-conexion' });
  assert.deepEqual(await checkForUpdate('1.0.1', async () => resp({}, 404)), { error: 'sin-respuesta' });
  assert.deepEqual(await checkForUpdate('1.0.1', async () => resp(rel('v1.0.2', []))), { error: 'sin-respuesta' });
});

test('parseLatestRelease: etiqueta v1.0.5-12 (número de compilación) → versión 1.0.5', () => {
  const r = parseLatestRelease({ tag_name: 'v1.0.5-12', assets: [{ name: 'Lister.apk', browser_download_url: 'https://x/Lister.apk' }] });
  assert.equal(r.version, '1.0.5');
});

test('parseLatestRelease prefiere Stash.apk y sigue aceptando Lister.apk', () => {
  const both = { tag_name: 'v1.2.2-30', assets: [{ name: 'Lister.apk', browser_download_url: 'https://x/Lister.apk' }, { name: 'Stash.apk', browser_download_url: 'https://x/Stash.apk' }] };
  assert.deepEqual(parseLatestRelease(both), { version: '1.2.2', url: 'https://x/Stash.apk' });
});
