import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseLst, decodeBytes } from '../www/js/parser.js';

const EXPECTED = {
  animes: [1531, 589133745003],
  marvel: [666, 1155268166580],
  dc: [392, 622866961639],
  novelas: [128, 84974826659],
  juegos: [54, 281428068600],
  programas: [38, 71743648856],
};
const read = (k) => fs.readFileSync(new URL(`./fixtures/${k}.lst`, import.meta.url), 'utf8');

for (const [key, [files, bytes]] of Object.entries(EXPECTED)) {
  test(`parseLst ${key}: totals match the listing footer`, () => {
    const { root, footer } = parseLst(read(key));
    assert.equal(root.count, files);
    assert.equal(root.bytes, bytes);
    assert.deepEqual(footer, { files, bytes });
  });
}

test('parseLst throws no-es-listado for text that is not a listing', () => {
  assert.throws(() => parseLst('hola'), /no-es-listado/);
  assert.throws(() => parseLst(''), /no-es-listado/);
});

test('parseLst reads a footer written "total siz1,155" (missing e)', () => {
  const text = 'A\\\n   x.mkv   10\n\ntotal files 1    total siz1,155\n';
  assert.deepEqual(parseLst(text).footer, { files: 1, bytes: 1155 });
});

test('parseLst trims folder names (leading space before DLC)', () => {
  const { root } = parseLst(read('juegos'));
  const game = root.dirs.get('Marvel Ultimate Alliance 3 The Black Order');
  assert.ok(game, 'game folder exists');
  assert.ok(game.dirs.get('DLC'), 'DLC child exists with trimmed name');
});

test('parseLst keeps loose root files in root.files', () => {
  const { root } = parseLst(read('juegos'));
  assert.deepEqual(root.files.map((f) => f.name), ['NX.latest.zip']);
  assert.equal(root.files[0].size, 477324901);
});

test('parseLst handles CRLF and keeps apostrophes in folder names', () => {
  const { root } = parseLst(read('juegos'));
  assert.ok([...root.dirs.keys()].some((n) => n.startsWith('Luigi’s Mansion 3')));
});

test('decodeBytes falls back to windows-1252 when not valid UTF-8', () => {
  const bytes = Uint8Array.from([0x54, 0x72, 0xe1, 0x69, 0x6c, 0x65, 0x72]);
  assert.equal(decodeBytes(bytes), 'Tráiler');
  assert.equal(decodeBytes(new TextEncoder().encode('Tráiler')), 'Tráiler');
});
