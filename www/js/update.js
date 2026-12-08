// Comprobación de versión nueva contra los Releases de GitHub.
export const RELEASES_URL = 'https://api.github.com/repos/LuisARF04/app-listers/releases/latest';

const parts = (v) => String(v).replace(/^v/i, '').split('.').map((n) => Number(n) || 0);

export function compareVersions(a, b) {
  const pa = parts(a), pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function parseLatestRelease(json) {
  // Desde 1.2.2 la app se llama Stash; las versiones viejas siguen buscando Lister.apk (se publican los dos).
  const asset = json?.assets?.find((a) => a.name === 'Stash.apk') ?? json?.assets?.find((a) => a.name === 'Lister.apk');
  if (!json?.tag_name || !asset?.browser_download_url) return null;
  return { version: /\d+(?:\.\d+)+/.exec(json.tag_name)?.[0] ?? json.tag_name.replace(/^v/i, ''), url: asset.browser_download_url };
}

export async function checkForUpdate(current, fetcher) {
  let r;
  try { r = await fetcher(RELEASES_URL); } catch { return { error: 'sin-conexion' }; }
  let latest = null;
  try { latest = r.ok ? parseLatestRelease(await r.json()) : null; } catch { /* respuesta rota */ }
  if (!latest) return { error: 'sin-respuesta' };
  if (current && compareVersions(latest.version, current) <= 0) return { available: false, version: latest.version };
  return { available: true, ...latest };
}
