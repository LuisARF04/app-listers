// Sitios de descarga: busca en la portada (o en el buscador) de cada sitio si ya subieron algo de «Por descargar».
// La misma lógica está en native/SiteMatcher.java para la revisión en segundo plano; las dos pasan
// las pruebas de tests/fixtures/sites.json.

export const DEFAULT_SITES = ['https://www.descargatepelis.com/', 'https://www.latinomegahd.net/', 'https://pelismkvhd.com/', 'https://pelisenhd.org/'];

// Igual que CheckWorker.key: sin acentos, sin artículos, solo letras y números.
export function key(t) {
  return String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/\b(the|el|la|los|las|a|an)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

const ENT = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>' };
function decode(s) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? (/^([a-z])(acute|grave|tilde|uml|circ)$/i.exec(n)?.[1] ?? m));
}

const SKIP = /^(#|javascript:|mailto:)|[?&]s=|\/(tag|category|categoria|page|genero|etiqueta|author|calidad)\//i;
export const isBlocked = (html) => /cf-browser-verification|challenge-platform|<title>\s*(just a moment|attention required)/i.test(html ?? '');

// Enlaces de la página: [dirección absoluta, texto]. El texto junta lo que se lee, el atributo title y el nombre del enlace.
export function links(html, base) {
  const out = [];
  for (const m of String(html ?? '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1];
    if (!href || SKIP.test(href)) continue;
    let url;
    try { url = new URL(decode(href), base).href; } catch { continue; }
    const title = /title\s*=\s*["']([^"']*)["']/i.exec(m[1])?.[1] ?? '';
    const slug = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    const parts = [m[2].replace(/<[^>]+>/g, ' '), title, slug.replace(/[-_]+/g, ' ')].map((x) => decode(x).replace(/\s+/g, ' ').trim()).filter(Boolean);
    out.push([url, parts.join(' '), parts]);
  }
  return out;
}

const SERIES_WORD = /\b(temporadas?|season|series?|s\d{1,2}|t\d{1,2}|capitulos?|episodios?)\b/;
// ¿Este enlace es ese título? El nombre tiene que ir al principio (del texto, del title o del nombre del enlace),
// así «King» no es «Tulsa King». Película: además el año. Serie: una marca de serie o temporada, o su año.
export function matches(text, item, parts = [text]) {
  const k = ` ${key(text)} `;
  const year = item.year ? new RegExp(`(^|\\D)${item.year}(\\D|$)`).test(text) : false;
  const starts = parts.map((x) => `${key(x.replace(/^(\s*\[[^\]]*\])+/, ''))} `);
  const named = [item.title, ...(item.alt ?? [])].some((t) => { const kt = key(t); return kt.length >= 2 && starts.some((x) => x.startsWith(`${kt} `)); });
  if (!named) return false;
  if (item.kind === 'series') return year || SERIES_WORD.test(k);
  return item.year ? year : !SERIES_WORD.test(k);
}

export function findOnPage(html, base, item) {
  const hit = links(html, base).find(([, text, parts]) => matches(text, item, parts));
  return hit ? { url: hit[0], text: hit[1] } : null;
}

// Portada y búsqueda. Si la dirección lleva {q}, es la búsqueda del sitio; si no, se usa la de WordPress (?s=).
export function siteUrls(site, query) {
  const raw = /^https?:\/\//i.test(site) ? site : `https://${site}`;
  const u = new URL(raw.replace('{q}', '__Q__'));
  const q = encodeURIComponent(query ?? '');
  if (raw.includes('{q}')) return { home: `${u.origin}/`, search: u.href.replace('__Q__', q) };
  const home = u.pathname === '/' ? `${u.origin}/` : u.href;
  return { home, search: `${u.origin}/?s=${q}` };
}

export const siteName = (site) => {
  try { return new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname.replace(/^www\./, ''); } catch { return site; }
};

// Para Ajustes → Probar: abre la portada y dice si se puede leer y cuántos enlaces tiene.
export async function testSite(site, fetcher = fetch) {
  const { home } = siteUrls(site, '');
  try {
    const r = await fetcher(home, { headers: { Accept: 'text/html' } });
    if (!r.ok) return { site, ok: false, why: `responde ${r.status}` };
    const html = await r.text();
    if (isBlocked(html)) return { site, ok: false, why: 'pide verificar que eres humano' };
    const n = links(html, home).length;
    return n ? { site, ok: true, links: n, html } : { site, ok: false, why: 'la página no tiene enlaces que leer' };
  } catch {
    return { site, ok: false, why: 'no abre desde tu conexión' };
  }
}

// Busca un título en todos los sitios a la vez: primero en la portada y, si no está, con el buscador del sitio.
// onUpdate recibe cada sitio en cuanto termina. Resultado por sitio: found (con url y texto), none o error (con why).
export async function searchSites(sites, item, fetcher = fetch, onUpdate = () => {}) {
  const read = async (url) => {
    const r = await fetcher(url, { headers: { Accept: 'text/html' } });
    if (!r.ok) throw Object.assign(new Error(), { why: `responde ${r.status}` });
    const html = await r.text();
    if (isBlocked(html)) throw Object.assign(new Error(), { why: 'pide verificar que eres humano' });
    return html;
  };
  return Promise.all(sites.map(async (site) => {
    let res;
    try {
      const { home, search } = siteUrls(site, item.title);
      let hit = findOnPage(await read(home), home, item);
      if (!hit) hit = findOnPage(await read(search), search, item);
      res = hit ? { site, status: 'found', ...hit } : { site, status: 'none' };
    } catch (e) {
      res = { site, status: 'error', why: e.why ?? 'no abre desde tu conexión' };
    }
    onUpdate(res);
    return res;
  }));
}
