// Estadísticas de la colección (solo lo que tienes: no cuenta «Por descargar»).
import { progressOf } from './library.js';

export function collectionStats(items, watch = {}, collections = []) {
  const own = items.filter((i) => !i.wanted && i.kind !== 'tool');
  const video = own.filter((i) => i.kind === 'movie' || i.kind === 'series');
  const total = { titles: own.length, bytes: own.reduce((a, i) => a + (i.bytes ?? 0), 0) };
  const byCollection = collections.map(([key, name]) => {
    const list = own.filter((i) => i.collection === key);
    return { key, name, count: list.length, bytes: list.reduce((a, i) => a + (i.bytes ?? 0), 0) };
  }).filter((c) => c.count);
  const q = { '4K': 0, '1080p': 0, '720p': 0, 'Sin dato': 0 };
  for (const i of video) {
    const qs = i.media?.qualities ?? [];
    if (qs.includes('2160p') || qs.includes('4K')) q['4K']++;
    else if (qs.includes('1080p')) q['1080p']++;
    else if (qs.some((x) => /720p|480p|576p/.test(x))) q['720p']++;
    else q['Sin dato']++;
  }
  const latino = video.filter((i) => (i.media?.audio ?? []).some((a) => /latino/i.test(a))).length;
  // Audios: cada título en un solo grupo.
  const aud = { 'Dual Audio': 0, Latino: 0, Castellano: 0, 'V.O.S.E': 0, 'Sin dato': 0 };
  for (const i of video) aud[audioGroup(i.media)]++;
  const dec = new Map();
  for (const i of video) if (i.year) { const d = `${Math.floor(i.year / 10) * 10}s`; dec.set(d, (dec.get(d) ?? 0) + 1); }
  const decades = [...dec.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  let seenTitles = 0, inProgress = 0;
  for (const i of video) {
    const p = progressOf(i, watch[i.id]);
    if (p.done >= p.total && p.done > 0) seenTitles++;
    else if (p.done > 0) inProgress++;
  }
  const biggest = [...own].sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0)).slice(0, 5);
  return { total, byCollection, quality: Object.entries(q), latino, audios: Object.entries(aud), decades, seen: { titles: seenTitles, of: video.length, inProgress }, biggest };
}

export function audioGroup(m = {}) {
  const a = m.audio ?? [];
  if (m.dual || (a.includes('Latino') && a.includes('Inglés'))) return 'Dual Audio';
  if (a.includes('Latino')) return 'Latino';
  if (a.includes('Castellano')) return 'Castellano';
  if (m.vose || m.subs) return 'V.O.S.E';
  return 'Sin dato';
}
