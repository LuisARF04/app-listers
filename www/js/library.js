// Lógica de la biblioteca: novedades, orden, filtros, pendientes, vistos y tema.
import { searchItems } from './catalog.js';

const eps = (it) => (it.seasons?.length ? it.seasons.reduce((s, x) => s + (x.episodes ?? 0), 0) : it.files ?? 0);

export function diffCollections(oldItems, newItems) {
  if (!oldItems) return { added: [], grown: [] };
  const before = new Map(oldItems.map((i) => [i.id, i]));
  const added = [], grown = [];
  for (const it of newItems) {
    const o = before.get(it.id);
    if (!o) { if (it.kind !== 'tool') added.push({ id: it.id, title: it.title }); continue; }
    const d = eps(it) - eps(o);
    if (it.kind === 'series' && d > 0) grown.push({ id: it.id, title: it.title, episodes: d });
  }
  return { added, grown };
}

export function sortItems(items, by) {
  const l = [...items];
  if (by === 'nombre') l.sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base', numeric: true }));
  else if (by === 'anio') l.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));
  else if (by === 'tamano') l.sort((a, b) => b.bytes - a.bytes);
  return l;
}

const isSeen = (it, watch) => !!watch?.[it.id]?.seen;

export function filterItems(items, f = {}, watch = {}) {
  return items.filter((it) => {
    if (f.estado === 'completas' && it.status !== 'complete') return false;
    if (f.estado === 'incompletas' && it.status !== 'partial' && it.status !== 'empty') return false;
    if (f.estado === 'emision' && it.status !== 'airing') return false;
    if (f.estado === 'vistas' && !isSeen(it, watch)) return false;
    if (f.estado === 'porver' && isSeen(it, watch)) return false;
    if (f.hd && !it.media?.qualities?.some((q) => q === '1080p' || q === '4K')) return false;
    if (f.latino && !it.media?.audio?.includes('Latino')) return false;
    return true;
  });
}

export const pendingItems = (items) =>
  items.filter((it) => it.kind !== 'tool' && ['partial', 'empty', 'airing'].includes(it.status));

const parts = (it) => (it.kind === 'series' && it.seasons.length ? it.seasons.length : 1);

export function progressOf(it, w) {
  const total = parts(it);
  if (!w) return { done: 0, total };
  if (w.seen) return { done: total, total };
  return { done: total > 1 || it.kind === 'series' ? (w.seasons ?? []).filter((i) => i < total).length : 0, total };
}

export function toggleSeen(it, w) {
  const seen = !w?.seen;
  return { seen, seasons: seen ? Array.from({ length: parts(it) }, (_, i) => i) : [] };
}

export function toggleSeason(it, w, index) {
  const set = new Set(w?.seen ? Array.from({ length: parts(it) }, (_, i) => i) : w?.seasons ?? []);
  if (set.has(index)) set.delete(index); else set.add(index);
  const seasons = [...set].sort((a, b) => a - b);
  return { seen: seasons.length === parts(it), seasons };
}

export function continueWatching(items, watch = {}) {
  return items.filter((it) => {
    const p = progressOf(it, watch[it.id]);
    return p.done > 0 && p.done < p.total;
  });
}

export const resolveTheme = (pref, systemDark) => (pref === 'auto' ? (systemDark ? 'dark' : 'light') : pref);

export function searchAll(collections, query) {
  if (!query.trim()) return [];
  return searchItems(Object.values(collections).flatMap((c) => c.items ?? []), query);
}

// Un nivel de carpetas: las subcarpetas que cuelgan de «prefix» y los títulos que están justo ahí.
export function folderLevel(items, prefix) {
  const map = new Map();
  const loose = [];
  for (const it of items) {
    const p = it.path ?? (it.group ? [it.group] : []);
    if (p.length < prefix.length || prefix.some((x, i) => p[i] !== x)) continue;
    if (p.length === prefix.length) { loose.push(it); continue; }
    const name = p[prefix.length];
    if (!map.has(name)) map.set(name, { name, items: [], bytes: 0 });
    const f = map.get(name);
    f.items.push(it);
    f.bytes += it.bytes;
  }
  return { folders: [...map.values()], loose };
}

// Subcarpetas de una colección (p. ej. MCU, X-Men…), en el orden del listado.
export function foldersOf(items) {
  const map = new Map();
  for (const it of items) {
    if (!it.group) continue;
    if (!map.has(it.group)) map.set(it.group, { name: it.group, items: [], bytes: 0 });
    const f = map.get(it.group);
    f.items.push(it);
    f.bytes += it.bytes;
  }
  return [...map.values()];
}

// Cambios que hace la persona desde la app (mantener pulsado): títulos quitados y títulos movidos de carpeta.
// Se guardan aparte y se aplican sobre el catálogo, así sobreviven a volver a cargar el .lst.
export function applyOverrides(collections, ov = {}) {
  const deleted = new Set(ov.deleted ?? []);
  const moved = ov.moved ?? {};
  const out = {};
  for (const [k, c] of Object.entries(collections)) {
    out[k] = { ...c, items: (c.items ?? []).filter((i) => !deleted.has(i.id))
      .map((i) => (moved[i.id] ? { ...i, path: moved[i.id], group: moved[i.id][0] ?? null } : i)) };
  }
  return out;
}

// Todas las carpetas (y subcarpetas) de una colección, en orden, para elegir a dónde mover un título.
export function folderPaths(items) {
  const seen = new Map();
  for (const i of items) {
    const p = i.path ?? (i.group ? [i.group] : []);
    for (let n = 1; n <= p.length; n++) {
      const key = p.slice(0, n).join('\u0000');
      if (!seen.has(key)) seen.set(key, p.slice(0, n));
    }
  }
  return [...seen.values()];
}

// Títulos renombrados al subir un listado nuevo: mismo tipo, misma colección y mismo año, y además
// casi el mismo tamaño (los archivos no cambian aunque cambie el nombre) o un nombre parecido.
// Devuelve id viejo → id nuevo, uno a uno y solo para lo que ya no existe con su id de antes.
const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = (t) => new Set(norm(t).split(' ').filter((w) => w.length > 1));
function similar(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  const shared = [...A].filter((w) => B.has(w)).length;
  return shared / Math.min(A.size, B.size) >= 0.6;
}
export function matchRenamed(oldItems = [], newItems = []) {
  const newIds = new Set(newItems.map((i) => i.id));
  const oldIds = new Set(oldItems.map((i) => i.id));
  const gone = oldItems.filter((o) => !newIds.has(o.id) && !o.wanted);
  const fresh = newItems.filter((n) => !oldIds.has(n.id));
  const pairs = [];
  for (const o of gone) {
    for (const n of fresh) {
      if (n.kind !== o.kind || n.collection !== o.collection) continue;
      if (o.year && n.year && o.year !== n.year) continue;
      const sameSize = o.bytes > 0 && n.bytes > 0 && Math.abs(o.bytes - n.bytes) / Math.max(o.bytes, n.bytes) <= 0.02;
      const sameFiles = (o.files ?? 0) > 0 && o.files === n.files;
      const names = [o.title, o.altTitle].filter(Boolean), nnames = [n.title, n.altTitle].filter(Boolean);
      const sameName = names.some((a) => nnames.some((b) => similar(a, b)));
      const score = (sameSize ? 3 : 0) + (sameFiles ? 1 : 0) + (sameName ? 3 : 0);
      if (score >= 3) pairs.push([score, o.id, n.id, sameName]);
    }
  }
  // Sin nombre parecido (solo tamaño/archivos) se acepta únicamente si no hay otra opción posible, ni de un lado ni del otro.
  const perOld = new Map(), perNew = new Map();
  for (const [, o, n, named] of pairs) if (!named) { perOld.set(o, (perOld.get(o) ?? 0) + 1); perNew.set(n, (perNew.get(n) ?? 0) + 1); }
  const ok = pairs.filter(([, o, n, named]) => named || (perOld.get(o) === 1 && perNew.get(n) === 1));
  ok.sort((a, b) => b[0] - a[0]);
  const map = new Map(), used = new Set();
  for (const [, o, n] of ok) {
    if (map.has(o) || used.has(n)) continue;
    map.set(o, n);
    used.add(n);
  }
  return map;
}
