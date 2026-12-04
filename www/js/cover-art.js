// Carátula generada: color, iniciales e icono deterministas por título.
export function generatedCover(title, kind) {
  const t = String(title);
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const words = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials = words.slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  const icon = { series: 'tv', movie: 'film', game: 'gamepad', program: 'window', tool: 'wrench' }[kind] ?? 'film';
  return { hue: h % 360, initials, icon };
}
