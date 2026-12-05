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

// Descarga nativa de Android: sin CORS y con bytes exactos (el fetch parcheado de Capacitor
// estropea los archivos binarios). Usa la carpeta privada de la app: no pide permisos.
async function nativeDownload(url) {
  const fs = window.Capacitor?.Plugins?.Filesystem;
  if (!fs?.downloadFile || !fs?.readFile) return null;
  const path = `tmp-covers/${Date.now()}-${Math.random().toString(36).slice(2)}.img`;
  await fs.downloadFile({ url, path, directory: 'CACHE', recursive: true });
  try {
    const { data } = await fs.readFile({ path, directory: 'CACHE' });
    return await (await fetch(`data:application/octet-stream;base64,${data}`)).blob();
  } finally {
    fs.deleteFile?.({ path, directory: 'CACHE' }).catch(() => {});
  }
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
