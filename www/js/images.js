// Descarga y preparación de imágenes (solo navegador / teléfono).

// Reduce la imagen y la convierte a JPEG. Si el archivo no es una imagen válida, lanza error:
// así nunca se guarda una carátula corrupta.
export async function shrinkImage(blob, maxW = 360, { alpha = false } = {}) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxW / bmp.width);
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d');
  if (!alpha) { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); }
  c.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('imagen-corrupta'))), alpha ? 'image/png' : 'image/jpeg', 0.85));
}

// Descarga nativa de Android (CapacitorHttp, incluido en Capacitor): sin CORS y con bytes exactos,
// porque el fetch parcheado estropea los archivos binarios. No guarda nada en el teléfono.
async function nativeDownload(url) {
  const http = window.Capacitor?.isNativePlatform?.() ? window.Capacitor?.Plugins?.CapacitorHttp : null;
  if (!http?.request) return null;
  const r = await http.request({ url, method: 'GET', responseType: 'blob', headers: { 'User-Agent': 'Stash-Android' } });
  if (r.status < 200 || r.status >= 300) throw new Error(`imagen ${r.status}`);
  if (typeof r.data !== 'string' || !r.data) return null;
  return (await fetch(`data:application/octet-stream;base64,${r.data}`)).blob();
}

export function makeImageLoader(fetcher) {
  return async (url, item) => {
    let blob = null;
    try { blob = await nativeDownload(url); } catch { /* se prueba con fetch */ }
    if (!blob) {
      const r = await fetcher(url);
      if (!r.ok) throw new Error(`imagen ${r.status}`);
      blob = await r.blob();
    }
    // Los iconos de programas conservan la transparencia y se ven enteros dentro del recuadro.
    return item?.kind === 'program' ? shrinkImage(blob, 256, { alpha: true }) : shrinkImage(blob);
  };
}
