import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLst } from '../www/js/parser.js';
import { buildCatalogFromTexts, collectionFromFilename, partKey } from '../www/js/catalog.js';

const lst = (lines) => [...lines, 'total files 1    total size 1'].join('\n');
const build = (texts, col) => buildCatalogFromTexts(texts, col);

test('colecciones nuevas y partes por nombre de archivo', () => {
  assert.equal(collectionFromFilename('Series [HD]-1.lst'), 'series');
  assert.equal(collectionFromFilename('Películas [HD].lst'), 'peliculas');
  assert.equal(collectionFromFilename('Peliculas [HD]-1.lst'), 'peliculas');
  assert.equal(partKey('Series [HD]-2.lst'), 'part2');
  assert.equal(partKey('Series [HD].lst'), 'part0');
  assert.equal(partKey('marvel.lst'), 'part0');
});

test('series: una serie repartida en dos archivos sale una vez con todas sus temporadas', () => {
  const a = lst([
    'House of the Dragon [2022-2024] [HD]\\House of the Dragon [Temporada 1] [2022] [HD]\\',
    '   House of the Dragon - S01E01.mkv     10',
    'House of the Dragon [2022-2024] [HD]\\House of the Dragon [Temporada 2] [2024] [HD]\\',
    '   House of the Dragon - S02E01.mkv     10',
  ]);
  const b = lst(['House of the Dragon [Temporada 3] [2026] [HD]\\', '   House of the Dragon - S03E01.mkv     10']);
  const items = build([a, b], 'series');
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].seasons.map((s) => s.number), [1, 2, 3]);
  assert.equal(items[0].id, 'series:house-of-the-dragon:2022');
  assert.equal(items[0].files, 3);
  assert.equal(items[0].years, '2022-2026');
});

test('series: se une si una temporada suelta empieza por el nombre de otra; no si es otra serie', () => {
  const a = lst([
    'High Potential_ Detective Inesperada [2024-2026] [HD]\\', '   HP - S01E01.mkv     10',
    'Stranger Things [2016-2025] [HD]\\Stranger Things [Temporada 1] [2016] [HD]\\', '   ST - S01E01.mkv     10',
  ]);
  const b = lst([
    'High Potential [Temporada 2] [2025-2026] [HD]\\', '   HP - S02E01.mkv     10',
    'Stranger Things Relatos del 85 [2026] [HD]\\', '   R - S01E01.mkv     10',
  ]);
  const titles = build([a, b], 'series').map((i) => `${i.title}:${i.seasons.length}`).sort();
  assert.deepEqual(titles, ['High Potential: Detective Inesperada:2', 'Stranger Things Relatos del 85:1', 'Stranger Things:1']);
});

test('series: carpetas de temporada «T01» y «S02» se numeran', () => {
  const t = lst([
    'Cobra Kai [2018-2025] [HD]\\T01\\', '   CK - S01E01.mkv     10',
    'Cobra Kai [2018-2025] [HD]\\S02\\', '   CK - S02E01.mkv     10',
  ]);
  assert.deepEqual(build([t], 'series')[0].seasons.map((s) => s.number), [1, 2]);
});

test('películas: carpetas, sagas (con subcarpetas o archivos) y sueltas en «Otras películas»', () => {
  const a = lst([
    'Películas [HD] [1955-2025]\\Coco [2017] [HD]\\', '   Coco (2017) 1080p.mkv     10',
    'Películas [HD] [1955-2025]\\French Lover [2025] [HD]\\', '   French Lover 2025.mkv     10',
    'Películas [HD] [1955-2025]\\French Lover [2025] [HD]\\Trailer [HD]\\', '   t.mkv     1',
    'Películas [HD] [2026]\\Toy Story 5 [2026] [HD]\\', '   Toy Story 5.mkv     10',
    'Películas [HD] [Sagas]\\Batman_ The Dark Night [2005-2012] [HD]\\Batman Begins (2005) MAX WEB-DL 1080p Latino [GDriveLatinoHD]\\',
    '   Batman Begins (2005) MAX WEB-DL 1080p Latino [GDriveLatinoHD].mkv     10',
    'Películas [HD] [Sagas]\\Batman_ The Dark Night [2005-2012] [HD]\\The Dark Knight (2008) MAX WEB-DL 1080p Latino [GDriveLatinoHD]\\',
    '   The Dark Knight (2008) MAX WEB-DL 1080p Latino [GDriveLatinoHD].mkv     10',
    'Películas [HD] [Sagas]\\Aladdin [1992-1996] [HD]\\',
    '   Aladdin (1992) 1080p Latino.mkv     10',
    '   Aladdin El Retorno de Jafar (1994) 1080p.mkv     10',
    '   Aladdin y el Rey de los Ladrones (1996) 1080p.mkv     10',
  ]);
  const b = lst([
    'Interestelar (2014) IMAX BDRip x265 1080p Latino WWW.GDRIVELatinoHD.NET.mkv     10',
    'Mother Mary (2026) AMZN WEB-DL 1080p.mkv     10',
    'Sin Fecha WEB-DL 1080p.mkv     10',
  ]);
  const items = build([a, b], 'peliculas');
  const by = Object.fromEntries(items.map((i) => [i.title, i]));
  assert.ok(items.every((i) => i.kind === 'movie'), 'todo son películas');
  assert.deepEqual(by.Coco.path, ['Películas 1955-2025']);
  assert.deepEqual(by['French Lover'].path, ['Películas 1955-2025'], 'una carpeta de tráiler no la vuelve saga');
  assert.deepEqual(by['Toy Story 5'].path, ['Películas 2026']);
  assert.deepEqual(by['Batman Begins'].path, ['Sagas', 'Batman: The Dark Night']);
  assert.equal(by['Batman Begins'].year, 2005);
  assert.deepEqual(by['The Dark Knight'].path, ['Sagas', 'Batman: The Dark Night']);
  assert.deepEqual(by['Aladdin El Retorno de Jafar'].path, ['Sagas', 'Aladdin']);
  assert.equal(by['Aladdin El Retorno de Jafar'].year, 1994);
  assert.deepEqual(by.Interestelar.path, ['Películas 1955-2025'], 'las sueltas van a la carpeta de su año');
  assert.deepEqual(by['Mother Mary'].path, ['Películas 2026']);
  assert.deepEqual(by['Sin Fecha'].path, ['Otras películas'], 'solo sin año queda aparte');
  assert.equal(by.Interestelar.year, 2014);
});

test('marvel: el camino es la subcarpeta (y group se mantiene)', () => {
  const t = lst(["Marvel's X-Men [2000-2020]\\01.X-Men [2000] [HD]\\", '   X-Men (2000).mkv     10']);
  const [x] = build([t], 'marvel');
  assert.deepEqual(x.path, ["Marvel's X-Men"]);
  assert.equal(x.group, "Marvel's X-Men");
});

test('carpetas sin vídeos (p. ej. subtítulos) no son temporadas', () => {
  const t = lst([
    'BATB [2012-2016] [HD]\\BATB [Temporada 3] [2014] [HD]\\', '   BATB - S03E01.mkv     10',
    'BATB [2012-2016] [HD]\\BATB [Temporada 3] [2014] [HD]\\SUBS\\episode 1\\', '   batb s03e01.srt     1',
  ]);
  assert.deepEqual(build([t], 'series')[0].seasons.map((s) => s.number), [3]);
});

test('sagas: en orden por el número delante o, si no hay, por año', () => {
  const t = lst([
    'Películas [HD] [Sagas]\\Aladdin [1992-1996] [HD]\\',
    '   Aladdin y el Rey de los Ladrones (1996) 1080p.mkv     10',
    '   Aladdin (1992) 1080p Latino.mkv     10',
    '   Aladdin El Retorno de Jafar (1994) 1080p.mkv     10',
    'Películas [HD] [Sagas]\\Shrek [2001-2010] [HD]\\02. Shrek 2 [2004] [HD]\\', '   s2.mkv     10',
    'Películas [HD] [Sagas]\\Shrek [2001-2010] [HD]\\01. Shrek [2001] [HD]\\', '   s1.mkv     10',
    'Películas [HD] [Sagas]\\Shrek [2001-2010] [HD]\\10. Shrek Felices Para Siempre [2010] [HD]\\', '   s4.mkv     10',
  ]);
  const items = build([t], 'peliculas');
  const saga = (n) => items.filter((i) => i.path[1] === n).map((i) => i.year);
  assert.deepEqual(saga('Aladdin'), [1992, 1994, 1996]);
  assert.deepEqual(saga('Shrek'), [2001, 2004, 2010]);
});

test('una carpeta Trailer o Trailers no es una temporada', () => {
  const t = lst([
    "Marvel's X-Men [2000-2020]\\01.X-Men [2000] [HD]\\", '   X-Men (2000).mkv     10',
    "Marvel's X-Men [2000-2020]\\01.X-Men [2000] [HD]\\Trailers\\", '   t1.mkv     1',
    "Marvel's X-Men [2000-2020]\\01.X-Men [2000] [HD]\\Trailer [HD]\\", '   t2.mkv     1',
  ]);
  const [x] = build([t], 'marvel');
  assert.equal(x.kind, 'movie');
  assert.equal(x.files, 1, 'los tráilers no cuentan como archivos de la película');
});

test('series (y colecciones planas) en orden alfabético aunque vengan en varias partes', () => {
  const a = lst(['Zorro [2020] [HD]\\', '   z - S01E01.mkv     10', 'Arrow [2012] [HD]\\', '   a - S01E01.mkv     10']);
  const b = lst(['Castle [2009] [HD]\\', '   c - S01E01.mkv     10', 'Ángel [1999] [HD]\\', '   n - S01E01.mkv     10']);
  assert.deepEqual(build([a, b], 'series').map((i) => i.title), ['Ángel', 'Arrow', 'Castle', 'Zorro']);
});

test('películas: carpetas normales en orden alfabético; las sagas mantienen su orden', () => {
  const t = lst([
    'Películas [HD] [1955-2025]\\Coco [2017] [HD]\\', '   c.mkv     10',
    'Películas [HD] [1955-2025]\\Avatar [2009] [HD]\\', '   a.mkv     10',
  ]);
  const b = lst(['Brave (2012) 1080p.mkv     10']);
  assert.deepEqual(build([t, b], 'peliculas').map((i) => i.title), ['Avatar', 'Brave', 'Coco']);
});
