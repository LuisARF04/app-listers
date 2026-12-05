// Calidad y audio deducidos de los nombres de los archivos, y marca «en emisión» del nombre de la carpeta.
const RES = [['4K', /\b(2160p|4k)\b/i], ['1080p', /1080p/i], ['720p', /720p/i], ['480p', /480p/i]];

export function mediaInfo(names) {
  const q = new Set();
  const a = new Set();
  for (const n of names) {
    for (const [label, re] of RES) if (re.test(n)) q.add(label);
    if (/\bdual\b/i.test(n)) { a.add('Latino'); a.add('Inglés'); }
    if (/\blatino\b|(^|[^a-z])lat([^a-z]|$)/i.test(n)) a.add('Latino');
    if (/castellano|espa[nñ]ol/i.test(n)) a.add('Castellano');
    if (/\b(english|ingl[eé]s)\b/i.test(n)) a.add('Inglés');
  }
  const order = (x, list) => list.filter((v) => x.has(v));
  return { qualities: order(q, ['4K', '1080p', '720p', '480p']), audio: order(a, ['Latino', 'Inglés', 'Castellano']) };
}

export const isAiring = (name) => /en\s+emisi[oó]n/i.test(name ?? '');
