import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, parseEpisode, parseNsp } from '../www/js/titles.js';

test('cleanTitle: universe folder keeps apostrophe and splits years', () => {
  const r = cleanTitle("Marvel's Cinematic Universe [2008-2024]");
  assert.equal(r.title, "Marvel's Cinematic Universe");
  assert.equal(r.years, '2008-2024');
  assert.equal(r.year, 2008);
});

test('cleanTitle: strips order prefix and quality tags', () => {
  const r = cleanTitle('01. Iron-Man [2008] [IMAX HD]');
  assert.equal(r.title, 'Iron-Man');
  assert.equal(r.year, 2008);
  assert.equal(cleanTitle("01.Marvel's Daredevil [Temporada 1] [2015] [HD]").title, "Marvel's Daredevil");
});

test('cleanTitle: underscore followed by space becomes a colon', () => {
  const r = cleanTitle('04.1 Marvel One-Shot_ The Consultant [2011] [HD]');
  assert.equal(r.title, 'Marvel One-Shot: The Consultant');
  assert.equal(r.year, 2011);
});

test('cleanTitle: reads season number and year', () => {
  const r = cleanTitle('DAN DA DAN [Temporada 2] [2025] [HD]');
  assert.equal(r.title, 'DAN DA DAN');
  assert.equal(r.season, 2);
  assert.equal(r.year, 2025);
});

test('cleanTitle: tolerates the "Tempoarada" typo from the listing', () => {
  assert.equal(cleanTitle('Loki [Tempoarada 1] [2021] [HD]').season, 1);
});

test('cleanTitle: separates a trailing version', () => {
  const r = cleanTitle('DB Browser (SQLite) v3.13.1');
  assert.equal(r.title, 'DB Browser (SQLite)');
  assert.equal(r.version, '3.13.1');
  assert.equal(cleanTitle('ESET NOD32 v8').version, '8');
  const o = cleanTitle('Microsoft Office 2021 v16.0.14527.20312 [64 bits]');
  assert.equal(o.title, 'Microsoft Office 2021');
  assert.equal(o.version, '16.0.14527.20312');
});

test('cleanTitle: plain series name', () => {
  const r = cleanTitle('Black Clover [2017-2021] [HD]');
  assert.deepEqual([r.title, r.year, r.years, r.season, r.version], ['Black Clover', 2017, '2017-2021', null, null]);
});

test('cleanTitle: nothing to strip and no years', () => {
  const r = cleanTitle('Balatro');
  assert.deepEqual([r.title, r.year, r.years], ['Balatro', null, null]);
});

test('parseEpisode: SxxEyy variants', () => {
  assert.deepEqual(parseEpisode('Black Clover - S01E001 [Dual 1080p].mkv'), { isVideo: true, season: 1, episode: 1 });
  assert.deepEqual(parseEpisode('Marvels.the.Punisher.S02E03.1080p.PGD..mkv'), { isVideo: true, season: 2, episode: 3 });
  assert.deepEqual(parseEpisode('Rent-a-Girlfriend.S01.E04.CR.WEB-DL.1080P.LMHD.mkv'), { isVideo: true, season: 1, episode: 4 });
  assert.deepEqual(parseEpisode('S1 E3 Marvel Zombis Temporada 1 (2025) 1080p.mkv'), { isVideo: true, season: 1, episode: 3 });
});

test('parseEpisode: NxMM prefix and absolute numbering', () => {
  assert.deepEqual(parseEpisode('2x01 Spy x Family.mkv'), { isVideo: true, season: 2, episode: 1 });
  assert.deepEqual(parseEpisode('Detective Conan - 0123 [HD].mkv'), { isVideo: true, season: null, episode: 123 });
  assert.deepEqual(parseEpisode('Detective Conan - 1076.5 [HD].mkv'), { isVideo: true, season: null, episode: 1076.5 });
  assert.deepEqual(parseEpisode('Detective Conan - 1093 [HD].ts'), { isVideo: true, season: null, episode: 1093 });
  assert.equal(parseEpisode('Los Hijos De Pandora - 002 [HD].mp4').episode, 2);
});

test('parseEpisode: movies and non-video files have no episode', () => {
  assert.deepEqual(parseEpisode('Iron-Man [2008] [Dual Audio] [IMAX WEB-DL 1080p].mkv'), { isVideo: true, season: null, episode: null });
  assert.equal(parseEpisode('Marvels Runaways - S01E01 - Reunion.srt').isVideo, false);
  assert.equal(parseEpisode('Iron-Man [2008].jpg').isVideo, false);
});

test('parseNsp: base, update and dlc by title id', () => {
  const base = parseNsp('Balatro [0100CD801CE5E000][v0].nsp');
  assert.deepEqual([base.base, base.kind, base.titleId], ['Balatro', 'base', '0100CD801CE5E000']);
  const upd = parseNsp('Balatro [0100CD801CE5E800][v524288][1.0.8].nsp');
  assert.deepEqual([upd.kind, upd.version], ['update', '1.0.8']);
  const dlc = parseNsp('Something [0100AAAA00000001][v0].nsp');
  assert.equal(dlc.kind, 'dlc');
});

test('parseNsp: names without title id', () => {
  assert.equal(parseNsp('EA Sports FC 27 (DLC).nsp').kind, 'dlc');
  assert.equal(parseNsp('EA Sports FC 27 (DLC).nsp').base, 'EA Sports FC 27');
  assert.equal(parseNsp('Pokemon Sword.nsp').kind, 'base');
  const u = parseNsp('Agatha Christie - Murder on the Orient Express [0100218017CD8800][v262144][US][Up v1.3.12].nsp');
  assert.deepEqual([u.kind, u.version], ['update', '1.3.12']);
  assert.equal(parseNsp('Grand Theft Auto San Andreas - The Definitive Edition [010065A014024000][v0](nsw2u.xyz).nsp').base,
    'Grand Theft Auto San Andreas - The Definitive Edition');
});

test('fileTitle: nombre del título según el archivo (otro idioma o nombre completo)', async () => {
  const { fileTitle } = await import('../www/js/titles.js');
  const cases = {
    'The Incredible Hulk [2008] [Dual Audio] [BRrip 1080p].mkv': 'The Incredible Hulk',
    'Los Vengadores [2012] [Dual Audio] [BDrip 1080p].mkv': 'Los Vengadores',
    'Iron Man 2 [2010] [Dual Audio] [BRrip 1080p].mkv': 'Iron Man 2',
    'Captain America_ The First Avenger [2011] [Dual Audio] [BRrip 1080p].mkv': 'Captain America: The First Avenger',
    'Superman 2025 IMAX WEB-DL 1080p.mkv': 'Superman',
    'Supergirl (2026) WEB-DL Dual 1080p.mkv': 'Supergirl',
    'Peacemaker S01E01 MAX WEB-DL 1080p Latino WWW.GDRIVELatinoHD.NET.mkv': 'Peacemaker',
    'Rent.a.Girlfriend.S04.E01.CR.WEB-DL.1080P.LMHD.mkv': 'Rent a Girlfriend',
    'Rent-a-Girlfriend.S01.E01.CR.WEB-DL.1080P.LMHD.mkv': 'Rent-a-Girlfriend',
    'Detective Conan - 0001 [HD].mkv': 'Detective Conan',
    '[APTX-Fansub] Magic Kaito 2010 - 01 FHD [B5CFD8B6].mp4': 'Magic Kaito',
    'It Takes Two [010092A0172E4000][v0].nsp': 'It Takes Two',
    'Marvel One-Shot_El Consultor (2011).mkv': 'Marvel One-Shot: El Consultor',
    'Chainsaw Man La Película Arco de Reze (2025) iT WEB-DL 1080p Latino.mkv': 'Chainsaw Man La Película Arco de Reze',
    'Euroviaje Censurado (2004) UNRATED BDRip x265 1080p Latino.mkv': 'Euroviaje Censurado',
    'Mother Mary (2026) AMZN WEB-DL 1080p.mkv': 'Mother Mary',
    'Arrow - S01E01 - Piloto (x264 1080p NF WEB-DL audio es-419 en subt es-419) [GDriveLatinoHD].mkv': 'Arrow',
  };
  for (const [name, want] of Object.entries(cases)) assert.equal(fileTitle(name), want, name);
  assert.equal(fileTitle('PzN5DVt.png'), null, 'las imágenes no cuentan');
});

test('las etiquetas de formato o edición no son parte del título', async () => {
  const { cleanTitle, fileTitle } = await import('../www/js/titles.js');
  assert.equal(cleanTitle('Misión Imposible REMASTERED [1996] [HD]').title, 'Misión Imposible');
  assert.equal(cleanTitle('Pecadores WEBRip [2025] [HD]').title, 'Pecadores');
  assert.equal(cleanTitle('The Green Mile WEBRip [1999]').title, 'The Green Mile');
  assert.equal(cleanTitle("Blade Runner Director's Cut [1982]").title, 'Blade Runner');
  assert.equal(cleanTitle('Titanic Remasterizada [1997]').title, 'Titanic');
  assert.equal(fileTitle('Rápidos y Furiosos 5 EXTENDED (2011) 1080p.mkv'), 'Rápidos y Furiosos 5');
  assert.equal(fileTitle('La Propuesta WEBRip (2009).mkv'), 'La Propuesta');
  assert.equal(fileTitle('The.Big.Bang.Theory. .-.S01E01.-.Pilotox265.1080p.vose.es-es.subt.es.GDriveLatinoHD.net.mkv'), 'The Big Bang Theory');
  assert.equal(cleanTitle('Spider-Man: Remastered Edition Collection [2002]').title.includes('Spider-Man'), true);
});
