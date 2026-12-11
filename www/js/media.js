// Datos técnicos deducidos de los nombres de los archivos: resolución, origen del vídeo (WEB-DL, BDRip…),
// códec, HDR, audio y subtítulos; y la marca «en emisión» del nombre de la carpeta.
const RES = [['4K', /\b(2160p|4k|uhd)\b/i], ['1080p', /1080p/i], ['720p', /720p/i], ['480p', /480p/i]];
// Origen: de dónde se sacó el vídeo. Del mejor al peor.
const SOURCES = [
  ['Remux', /\bremux\b/i],
  ['WEB-DL', /\bweb[-. ]?dl\b/i],
  ['WEBRip', /\bweb[-. ]?rip\b/i],
  ['BluRay', /\b(blu[-. ]?ray|bdremux)\b/i],
  ['BRRip', /\bbr[-. ]?rip\b/i],
  ['BDRip', /\bbd[-. ]?rip\b/i],
  ['HDTV', /\bhdtv\b/i],
  ['DVDRip', /\bdvd[-. ]?rip\b/i],
];
const CODECS = [['H.265', /\b(x265|h\.?265|hevc)\b/i], ['H.264', /\b(x264|h\.?264|avc)\b/i], ['AV1', /\bav1\b/i]];
const HDR = [['HDR10+', /\bhdr10\+|hdr10plus\b/i], ['HDR10', /\bhdr10\b(?!\+)/i], ['HDR', /\bhdr\b(?!10)/i], ['Dolby Vision', /\b(dv|dovi|dolby[ .]?vision)\b/i]];
const EXTRAS = [['IMAX', /\bimax\b/i], ['60 FPS', /\b60\s?fps\b/i]];

const pick = (names, table) => table.filter(([, re]) => names.some((n) => re.test(n))).map(([label]) => label);

export function mediaInfo(names) {
  const a = new Set();
  let subs = false, dual = false, vose = false;
  for (const n of names) {
    if (/\bdual\b/i.test(n)) { a.add('Latino'); a.add('Inglés'); dual = true; }
    if (/\bv\.?o\.?s\.?e\b|\bsubtitulad[oa]\b/i.test(n)) vose = true;
    if (/\blatino\b|(^|[^a-z])lat([^a-z]|$)|es-419|es[-_]la\b/i.test(n)) a.add('Latino');
    // Por ahora, todo lo que dice «Latino» en el nombre trae también el audio en inglés: se cuenta como Dual.
    if (/\blatino\b/i.test(n)) { a.add('Inglés'); dual = true; }
    // «es-lat en subt es» / «es-419 en-US subt …»: el «en» que va antes de los subtítulos es audio en inglés.
    const pre = n.split(/\bsubt?s?\b/i)[0];
    if (/es-(?:419|lat)\b/i.test(pre) && /(?:^|[\s(])en(?:-[a-z]{2})?(?=[\s)\]]|$)/i.test(pre)) a.add('Inglés');
    if (/castellano|espa[nñ]ol|\bes-es\b|\bspa\b/i.test(n)) a.add('Castellano');
    if (/\b(english|ingl[eé]s|eng)\b/i.test(n)) a.add('Inglés');
    // «audio es-419 en subt es-419»: idiomas del audio listados antes de «subt».
    const audio = /\baudio\s+([a-z0-9\s-]+?)(?:\s+sub|\)|$)/i.exec(n)?.[1];
    if (audio && /\ben\b/i.test(audio)) a.add('Inglés');
    if (/\bsub(s|t|titulad[oa]|titulos)?\b|\bvose\b/i.test(n)) subs = true;
  }
  const order = (x, list) => list.filter((v) => x.has(v));
  return {
    qualities: pick(names, RES),
    sources: pick(names, SOURCES),
    codecs: pick(names, CODECS),
    hdr: pick(names, HDR).filter((h, i, all) => !(h === 'HDR' && all.includes('HDR10'))),
    extras: pick(names, EXTRAS),
    audio: order(a, ['Latino', 'Inglés', 'Castellano']),
    subs,
    dual,
    vose,
  };
}

export const isAiring = (name) => /en\s+emisi[oó]n/i.test(name ?? '');
