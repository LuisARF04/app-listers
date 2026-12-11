import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseLst } from '../www/js/parser.js';
import { buildCatalog, collectionFromFilename, episodeRanges, searchItems, itemId } from '../www/js/catalog.js';

const load = (k) => parseLst(fs.readFileSync(new URL(`./fixtures/${k}.lst`, import.meta.url), 'utf8')).root;
const build = (k) => {
  const root = load(k);
  return { root, items: buildCatalog(root, k) };
};
const expand = (ranges) => {
  const out = new Set();
  for (const r of ranges) {
    const m = r.match(/^(\d+)-(\d+)$/);
    if (m) for (let n = Number(m[1]); n <= Number(m[2]); n++) out.add(n);
    else out.add(Number(r));
  }
  return out;
};

for (const k of ['animes', 'marvel', 'dc', 'novelas', 'juegos', 'programas']) {
  test(`buildCatalog ${k}: items account for every file in the listing`, () => {
    const { root, items } = build(k);
    // Todo archivo cuenta salvo los de las carpetas de tráilers, que no son parte del título.
    let tc = 0, tb = 0;
    const walk = (d, inTrailer) => {
      if (inTrailer) for (const f of d.files) { tc++; tb += f.size; }
      for (const [n, x] of d.dirs) walk(x, inTrailer || /^\s*trailers?\b/i.test(n));
    };
    walk(load(k), false);
    assert.equal(items.reduce((s, i) => s + i.files, 0), root.count - tc);
    assert.equal(items.reduce((s, i) => s + i.bytes, 0), root.bytes - tb);
    assert.equal(new Set(items.map((i) => i.id)).size, items.length, 'ids are unique');
  });
}

test('marvel: five groups, Iron-Man is a complete movie', () => {
  const { items } = build('marvel');
  assert.equal(new Set(items.map((i) => i.group)).size, 5);
  const iron = items.find((i) => i.title === 'Iron-Man' && i.year === 2008);
  assert.equal(iron.kind, 'movie');
  assert.equal(iron.status, 'complete');
});

test("marvel: X-Men'97 is a series with its nested 1992 season flattened (12 of 13 not downloaded)", () => {
  const { items } = build('marvel');
  const xm = items.find((i) => i.title.startsWith("X-Men'97") && i.year === 2024);
  assert.equal(xm.kind, 'series');
  const s = xm.seasons.find((x) => x.label === 'X-Men [Temporada 1] [1992]');
  assert.ok(s, 'nested season is flattened');
  assert.equal(s.episodes, 13);
  assert.equal(s.emptyFiles, 12);
});

test('dc: Arrow has 8 seasons and group Series', () => {
  const { items } = build('dc');
  const arrow = items.find((i) => i.title === 'Arrow');
  assert.equal(arrow.group, 'Series');
  assert.equal(arrow.kind, 'series');
  assert.equal(arrow.seasons.length, 8);
  assert.equal(arrow.seasons[0].number, 1);
});

test('animes: Detective Conan ranges cover 1-1210 compactly', () => {
  const { items } = build('animes');
  const conan = items.find((i) => i.title === 'Detective Conan');
  assert.equal(conan.kind, 'series');
  for (const s of conan.seasons) assert.ok(s.ranges.length <= 40, `${s.label}: ${s.ranges.length} ranges`);
  const main = conan.seasons[0];
  assert.ok(main.ranges.includes('1076.5'));
  assert.ok(main.ranges.includes('1203.5'));
  const covered = expand(main.ranges);
  for (const n of [1, 500, 1076, 1203, 1210]) assert.ok(covered.has(n), `episode ${n}`);
});

test('juegos: Balatro details, NX.latest.zip is a tool, DLC folder counted', () => {
  const { items } = build('juegos');
  const bal = items.find((i) => i.title === 'Balatro');
  assert.equal(bal.kind, 'game');
  assert.deepEqual(bal.details, { base: 1, updates: 1, dlc: 0, latestVersion: '1.0.8' });
  assert.equal(items.find((i) => i.title.startsWith('NX.latest')).kind, 'tool');
  const mua = items.find((i) => i.title === 'Marvel Ultimate Alliance 3 The Black Order');
  assert.ok(mua.details.dlc >= 1);
  assert.equal(items.find((i) => i.title === 'Luigi’s Mansion 3').kind, 'game');
});

test('programas: DB Browser has version 3.13.1', () => {
  const { items } = build('programas');
  const db = items.find((i) => i.title === 'DB Browser (SQLite)');
  assert.equal(db.version, '3.13.1');
  assert.equal(db.kind, 'program');
});

test('status: empty when every file is 0 bytes, partial when some are', () => {
  const text = [
    'File name                                 Size',
    '-----------------------------------------------',
    'Serie A [2020] [HD]\\',
    '   a S01E01.mkv                           0',
    '   a S01E02.mkv                           0',
    'Serie B [2021] [HD]\\',
    '   b S01E01.mkv                           0',
    '   b S01E02.mkv                           5',
    'Serie C [2022] [HD]\\',
    '   c S01E01.mkv                           7',
    'Serie D [2023] [HD]\\',
    'total files 5    total size 12',
  ].join('\n');
  const items = buildCatalog(parseLst(text).root, 'animes');
  const by = Object.fromEntries(items.map((i) => [i.title, i.status]));
  assert.equal(by['Serie A'], 'empty');
  assert.equal(by['Serie B'], 'partial');
  assert.equal(by['Serie C'], 'complete');
  assert.equal(by['Serie D'], 'empty', 'a folder with no files is empty');
});

test('status on real data: marvel has partial items, complete ones have no empty files', () => {
  const { items } = build('marvel');
  assert.ok(items.some((i) => i.status === 'partial'));
  for (const i of items) if (i.status === 'complete') assert.equal(i.emptyFiles, 0);
});

test('episodeRanges groups consecutive integers and keeps decimals apart', () => {
  assert.deepEqual(episodeRanges([1, 2, 3, 5, 6, 9]), ['1-3', '5-6', '9']);
  assert.deepEqual(episodeRanges([9, 1, 2]), ['1-2', '9']);
  assert.deepEqual(episodeRanges([1, 2, 2.5, 3]), ['1-3', '2.5']);
  assert.deepEqual(episodeRanges([]), []);
});

test('collectionFromFilename', () => {
  assert.equal(collectionFromFilename('Animes (HD).lst'), 'animes');
  assert.equal(collectionFromFilename('Juegos (NS).lst'), 'juegos');
  assert.equal(collectionFromFilename('Programas (PC).lst'), 'programas');
  assert.equal(collectionFromFilename('Marvel (HD).lst'), 'marvel');
  assert.equal(collectionFromFilename('DC (HD).lst'), 'dc');
  assert.equal(collectionFromFilename('Novelas (HD).lst'), 'novelas');
  assert.equal(collectionFromFilename('raro.lst'), null);
});

test('searchItems ignores accents and case', () => {
  const { items } = build('juegos');
  assert.ok(searchItems(items, 'luigi').some((i) => i.title === 'Luigi’s Mansion 3'));
  assert.ok(searchItems(items, 'BALATRO').length >= 1);
  assert.equal(searchItems(items, '').length, items.length);
  const novelas = build('novelas').items;
  assert.ok(searchItems(novelas, 'corazon').some((i) => i.title === 'Regreso al Corazón'));
});

test('itemId is stable and slugged', () => {
  assert.equal(itemId('animes', 'Black Clover', null), 'animes:black-clover:');
  assert.equal(itemId('marvel', 'Iron-Man', 2008), 'marvel:iron-man:2008');
});

test('programas: two versions of the same program get distinct stable ids', () => {
  const { items } = build('programas');
  const eset = items.filter((i) => i.title === 'ESET NOD32');
  assert.equal(eset.length, 2);
  assert.ok(eset.every((i) => !i.id.includes('~')), eset.map((i) => i.id).join());
  assert.notEqual(eset[0].id, eset[1].id);
});

test('«en emisión» en la carpeta: estado airing, mismo id, calidad y audio por temporada', () => {
  const text = [
    'Serie E [2024] [En emisión]\\',
    '   e S01E01 [Dual 1080p].mkv              10',
    '   e S01E02 [Dual 1080p].mkv              10',
    'Serie F [2024]\\',
    '   f S01E01 WEB-DL 720p Latino.mkv        10',
    'Serie G [2024]\\Temporada 2 (En emisión)\\',
    '   g S02E01 1080p.mkv                     10',
    'total files 4    total size 40',
  ].join('\n');
  const by = Object.fromEntries(buildCatalog(parseLst(text).root, 'animes').map((i) => [i.title, i]));
  assert.equal(by['Serie E'].status, 'airing');
  assert.equal(by['Serie E'].airing, true);
  assert.equal(by['Serie E'].id, itemId('animes', 'Serie E', 2024), 'el id no cambia por la marca');
  assert.deepEqual([by['Serie E'].media.qualities, by['Serie E'].media.audio], [['1080p'], ['Latino', 'Inglés']]);
  assert.equal(by['Serie F'].status, 'complete');
  assert.deepEqual(by['Serie F'].media.audio, ['Latino', 'Inglés']);
  assert.equal(by['Serie G'].status, 'airing');
  assert.equal(by['Serie G'].seasons[0].airing, true);
});

test('altTitle: nombre del archivo cuando no coincide con el de la carpeta', () => {
  const text = [
    'Marvel\\Hulk [2008] [HD]\\',
    '   The Incredible Hulk [2008] [Dual Audio] [BRrip 1080p].mkv     10',
    '   The Incredible Hulk [2008] [Dual Audio] [BRrip 1080p].jpg     1',
    'Marvel\\Thor [2011] [HD]\\',
    '   Thor [2011] [Dual Audio] [BRrip 1080p].mkv     10',
    'Marvel\\Iron-Man [2008] [HD]\\',
    '   Iron Man [2008] [Dual Audio].mkv     10',
    'total files 4    total size 31',
  ].join('\n');
  const by = Object.fromEntries(buildCatalog(parseLst(text).root, 'marvel').map((i) => [i.title, i]));
  assert.equal(by.Hulk.altTitle, 'The Incredible Hulk');
  assert.equal(by.Thor.altTitle, undefined);
  assert.equal(by['Iron-Man'].altTitle, undefined, 'guion o espacio da igual');
});

test('altTitle: no se usa un trozo del nombre de la carpeta', () => {
  const text = ['Assassins Creed The Rebel Collection\\', '   Assassins 1080p.nsp     10', 'total files 1    total size 10'].join('\n');
  assert.equal(buildCatalog(parseLst(text).root, 'juegos')[0].altTitle, undefined);
});

test('juegos: el Title ID del juego base queda en el título', () => {
  const text = ['Mario Kart 8 Deluxe\\', '   Mario Kart 8 Deluxe [0100152000022000][v0].nsp     10', '   Mario Kart 8 Deluxe [0100152000022800][v196608].nsp     5', 'total files 2    total size 15'].join('\n');
  assert.equal(buildCatalog(parseLst(text).root, 'juegos')[0].titleId, '0100152000022000');
});
