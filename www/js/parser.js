// Lector de listados .lst (texto de "Directory Lister": carpetas con "\" y archivos con tamaño).

export function decodeBytes(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const newDir = (name) => ({ name, dirs: new Map(), files: [], count: 0, bytes: 0 });
const toNumber = (s) => parseInt(String(s).replace(/,/g, ''), 10);

function totals(dir) {
  dir.count = dir.files.length;
  dir.bytes = dir.files.reduce((sum, f) => sum + f.size, 0);
  for (const child of dir.dirs.values()) {
    totals(child);
    dir.count += child.count;
    dir.bytes += child.bytes;
  }
}

export function parseLst(text) {
  const root = newDir('');
  let current = root;
  let footer = null;
  let seen = 0;

  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    if (/^File name\s/.test(raw) || /^-{10,}/.test(raw)) continue;

    const foot = raw.match(/^total files\s+([\d,]+)\s+total siz[a-z]*\s*([\d,]+)/i);
    if (foot) {
      footer = { files: toNumber(foot[1]), bytes: toNumber(foot[2]) };
      continue;
    }

    if (/^\s/.test(raw)) {
      // archivo dentro de la carpeta actual
      const m = raw.match(/^\s+(.+?)\s{2,}([\d,]+)\s*$/);
      current.files.push({ name: m ? m[1] : raw.trim(), size: m ? toNumber(m[2]) : 0 });
      seen++;
      continue;
    }

    const line = raw.trimEnd();
    if (line.endsWith('\\')) {
      // carpeta: ruta completa separada por "\"
      let dir = root;
      for (const part of line.split('\\').map((p) => p.trim()).filter(Boolean)) {
        if (!dir.dirs.has(part)) dir.dirs.set(part, newDir(part));
        dir = dir.dirs.get(part);
      }
      current = dir;
      seen++;
      continue;
    }

    const loose = line.match(/^(.+?)\s{2,}([\d,]+)$/);
    if (loose) {
      // archivo suelto en la raíz (sin espacios al inicio)
      root.files.push({ name: loose[1], size: toNumber(loose[2]) });
      seen++;
    }
  }

  if (seen === 0) throw new Error('no-es-listado');
  totals(root);
  return { root, footer };
}
