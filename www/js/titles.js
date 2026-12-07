// Limpieza de nombres de carpetas/archivos de los listados.

const VIDEO_EXT = /\.(mkv|mp4|avi|mov|ts|m4v|wmv)$/i;

// Etiquetas de formato, origen o edición que a veces se cuelan en el nombre (no son parte del título).
const FORMAT_WORDS = /\s+(?:WEB[-. ]?Rip|WEB[-. ]?DL|BR[-. ]?Rip|BD[-. ]?Rip|HD[-. ]?Rip|DVD[-. ]?Rip|HDTV|REMASTER(?:ED)?|Remasterizad[oa]|EXTENDED|Extendida|UNRATED|REPACK|PROPER|IMAX|Director'?s\s+Cut|Montaje\s+del\s+director|(?:2160|1080|720|480)p|x26[45]|HEVC|Dual|Latino)\b/gi;
export const stripFormatWords = (t) => String(t).replace(FORMAT_WORDS, ' ').replace(/\s+/g, ' ').trim();

export function cleanTitle(raw) {
  let s = String(raw).trim();

  const seasonMatch = s.match(/\[Temp\w*\s+(\d+)\]/i);
  const season = seasonMatch ? Number(seasonMatch[1]) : null;

  const yearsMatch = s.match(/\[(\d{4})(?:-(\d{4}))?\]/);
  const year = yearsMatch ? Number(yearsMatch[1]) : null;
  const years = yearsMatch ? (yearsMatch[2] ? `${yearsMatch[1]}-${yearsMatch[2]}` : yearsMatch[1]) : null;

  s = s.replace(/\[[^\]]*\]?/g, ' ').replace(/\s+/g, ' ').trim();

  // prefijo de orden: "04.1 Titulo", "01. Titulo", "01.Titulo"
  s = s.replace(/^\d+\.\d+\s+|^\d+\.\s*/, '');

  // versión al final: " v3.13.1" / " v8"
  let version = null;
  const v = s.match(/\s+v(\d+(?:\.\d+)*)$/i);
  if (v) {
    version = v[1];
    s = s.slice(0, v.index);
  }

  s = stripFormatWords(s.replace(/_\s/g, ': ').replace(/\s+/g, ' ').trim());
  return { title: s, year, years, season, version };
}

export function parseEpisode(fileName) {
  const name = String(fileName);
  if (!VIDEO_EXT.test(name)) return { isVideo: false, season: null, episode: null };

  let m = name.match(/\bS(\d{1,2})[.\s]?E(\d{1,4})(?!\d)/i);
  if (m) return { isVideo: true, season: Number(m[1]), episode: Number(m[2]) };

  m = name.match(/^(\d{1,2})x(\d{2,3})(?!\d)/i);
  if (m) return { isVideo: true, season: Number(m[1]), episode: Number(m[2]) };

  m = name.match(/-\s*(\d{3,4}(?:\.\d+)?)(?!\d)/);
  if (m) return { isVideo: true, season: null, episode: Number(m[1]) };

  return { isVideo: true, season: null, episode: null };
}

export function parseNsp(fileName) {
  let name = String(fileName).replace(/\.(nsp|nsz|xci|xcz)$/i, '');

  const idMatch = name.match(/\[([0-9A-Fa-f]{16})\]/);
  const titleId = idMatch ? idMatch[1].toUpperCase() : null;

  let version = null;
  const bracketVersion = name.match(/\[(\d+\.\d+(?:\.\d+)*)\]/);
  const upVersion = name.match(/Up\s+v(\d+(?:\.\d+)+)/i);
  if (bracketVersion) version = bracketVersion[1];
  else if (upVersion) version = upVersion[1];

  let kind;
  if (titleId) {
    const tail = titleId.slice(-3);
    kind = tail === '000' ? 'base' : tail === '800' ? 'update' : 'dlc';
  } else if (/dlc/i.test(name)) kind = 'dlc';
  else if (/\b(update|upd)\b/i.test(name)) kind = 'update';
  else kind = 'base';

  let base = name.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  base = base.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  return { base, titleId, kind, version };
}

// Nombre del título tal como lo trae un archivo de vídeo o de juego (suele ser el otro idioma o el nombre completo).
const VIDEO = /\.(mkv|mp4|avi|m4v|mov|wmv|ts|nsp|nsz|xci|xcz)$/i;
const CUT = /\s(?:-\s*)?(?:S\d{1,2}\s?E\d+|S\d{1,2}\b|\d{3,4}\b|WEB-?DL|BR-?rip|BD-?rip|HDTV|1080p|720p|2160p|4K|x26[45]|HEVC|IMAX|Dual|Latino|FHD|NF|MAX|CR|UNRATED|AMZN|DSNP|HMAX|ATVP|PCOK|WEB-?Rip|HDRip|DVDRip|REMASTER(?:ED)?|Remasterizad[oa]|EXTENDED|Extendida|REPACK|PROPER|Director'?s\s+Cut)/i;
const CUT_CASE = /\siT\b/; // etiqueta de iTunes: solo así, en minúscula-mayúscula («It» es una palabra normal)
export function fileTitle(name) {
  if (!VIDEO.test(name)) return null;
  let t = name.replace(/\.[^.]+$/, '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');
  const dots = (t.match(/\./g) ?? []).length;
  if ((!/\s/.test(t.trim()) && dots >= 2) || dots >= 4) t = t.replace(/\./g, ' ');
  t = ` ${t.replace(/_\s*/g, ': ')} `;
  for (const re of [CUT, CUT_CASE]) {
    const m = re.exec(t);
    if (m) t = t.slice(0, m.index);
  }
  t = t.replace(/\s+/g, ' ').replace(/^[\s\-:]+|[\s\-:]+$/g, '').trim();
  return t || null;
}
