// Carátulas desde fuentes gratuitas y sin cuenta, con varias alternativas por tipo de título.
// Cada fuente devuelve candidatos {title, year, url, source}. Si una falla (bloqueo, sin red),
// se pasa a la siguiente; las que fallan seguido se saltan un rato.

const q = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const httpError = (status) => Object.assign(new Error(`http-${status}`), { status });

// 404 = "no existe" (normal en Wikipedia); cualquier otro error HTTP es un fallo de la fuente.
// Wikimedia rechaza peticiones sin identificar (las del teléfono salen así): se manda Api-User-Agent.
const WIKI_HEADERS = { headers: { 'Api-User-Agent': 'Lister/1.0 (catalogo personal; Android)' } };

export async function req(fetcher, url, opts) {
  if (!opts && url.includes('wikipedia.org/')) opts = WIKI_HEADERS;
  const r = await (opts ? fetcher(url, opts) : fetcher(url));
  if (r.status === 404) return null;
  if (!r.ok) throw httpError(r.status);
  return r.json();
}

const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) || null : null);
const big = (u) => u.replace(/\d+x\d+bb/, '600x600bb');
const wikiBase = (lang) => `https://${lang}.wikipedia.org/api/rest_v1/page/summary/`;

// Nombre limpio de un programa a partir del nombre del instalador.
const PROGRAM_ALIASES = {
  vscode: 'Visual Studio Code', idm: 'Internet Download Manager', node: 'Node.js', githubdesktop: 'GitHub Desktop',
  potplayer: 'PotPlayer', msiafterburner: 'MSI Afterburner', psiphon3: 'Psiphon', psiphon: 'Psiphon',
  esetnod32: 'ESET NOD32 Antivirus', dbbrowsersqlite: 'DB Browser for SQLite', directx: 'DirectX',
  microsoftnetframework: '.NET Framework', microsoftvisualc: 'Microsoft Visual C++', jdownloader: 'JDownloader',
  driverpack: 'DriverPack Solution', telegramdesktop: 'Telegram', totalcommander: 'Total Commander',
  protonvpn: 'Proton VPN', trafficmonitor: 'TrafficMonitor', opencodec: 'OpenCodec', microsoftoffice: 'Microsoft Office',
  dolbyaudio: 'Dolby Atmos', drawio: 'draw.io', microsoftwindows: 'Microsoft Windows', mkvtoolnix: 'MKVToolNix',
};
const JUNK = /^(setup\d*|installer|install|x64|x86|amd64|arm64|win64|win32|64|32|bit|build|portable|full|final)$/i;
export function programSearchName(title) {
  const words = String(title)
    .replace(/\.(exe|msi|zip|rar|7z)$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[-_()]+/g, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !JUNK.test(w) && !/^v?\d[\d.]*$/i.test(w) && !/^\d+bit$/i.test(w));
  const clean = words.join(' ').replace(/\bGit Hub\b/g, 'GitHub').replace(/\bMSIAfterburner/i, 'MSI Afterburner').trim();
  const key = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = PROGRAM_ALIASES[key] ?? clean;
  return name === name.toLowerCase() ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}

// Índices incluidos en la app (se cargan una vez, solo si hacen falta).
const localCache = new Map();
function loadLocal(fetcher, path) {
  if (!localCache.has(path)) {
    localCache.set(path, req(fetcher, path).then((j) => { if (!j) localCache.delete(path); return j ?? null; }, (e) => { localCache.delete(path); throw e; }));
  }
  return localCache.get(path);
}
export const _resetLocalCache = () => localCache.clear();
const compact = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[™®©]/g, '').replace(/[^a-z0-9]/g, '');

const SOURCES = {
  async anilist(item, fetcher) {
    const body = JSON.stringify({
      query: 'query($s:String){Page(perPage:5){media(search:$s,type:ANIME){id title{romaji english}startDate{year}coverImage{extraLarge large}}}}',
      variables: { s: item.title },
    });
    const j = await req(fetcher, 'https://graphql.anilist.co', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body,
    });
    return (j?.data?.Page?.media ?? [])
      .map((m) => ({ ref: m.id ?? undefined, title: m.title?.english ?? m.title?.romaji, alt: [m.title?.romaji], year: m.startDate?.year ?? null, url: m.coverImage?.extraLarge ?? m.coverImage?.large, source: 'anilist' }))
      .filter((c) => c.url);
  },
  async kitsu(item, fetcher) {
    const j = await req(fetcher, `https://kitsu.io/api/edge/anime?filter[text]=${q(item.title)}&page[limit]=5`);
    return (j?.data ?? [])
      .map((d) => ({ title: d.attributes?.canonicalTitle, year: yearOf(d.attributes?.startDate), url: d.attributes?.posterImage?.large ?? d.attributes?.posterImage?.original, source: 'kitsu' }))
      .filter((c) => c.url);
  },

  async shikimori(item, fetcher) {
    const j = await req(fetcher, `https://shikimori.one/api/animes?search=${q(item.title)}&limit=5`);
    return (Array.isArray(j) ? j : [])
      .map((a) => ({ title: a.name, year: yearOf(a.aired_on), url: a.image?.original && !/missing/.test(a.image.original) ? new URL(a.image.original, 'https://shikimori.one').href : null, source: 'shikimori' }))
      .filter((c) => c.url);
  },
  async imdb(item, fetcher) {
    const j = await req(fetcher, `https://v3.sg.media-imdb.com/suggestion/x/${q(item.year ? `${item.title} ${item.year}` : item.title)}.json`);
    const want = item.kind === 'movie' ? /^(movie|tvMovie|video|short|tvShort|tvSpecial)$/ : item.kind === 'game' ? /^videoGame$/ : /^(tvSeries|tvMiniSeries)$/;
    return (j?.d ?? [])
      .filter((d) => want.test(d.qid ?? '') && d.i?.imageUrl)
      .map((d) => ({ title: d.l, year: d.y ?? null, url: d.i.imageUrl.replace(/\._V1_.*\.jpg$/, '._V1_QL80_UX500_.jpg'), source: 'imdb' }));
  },
  async wikidata(item, fetcher) {
    const name = programSearchName(item.title);
    const W = 'https://www.wikidata.org/w/api.php?';
    const found = await req(fetcher, `${W}action=wbsearchentities&search=${q(name)}&language=en&limit=5&format=json&origin=*`);
    const hits = (found?.search ?? []).filter((h) => titleMatches({ title: name }, { title: h.label }));
    if (!hits.length) return [];
    const ent = await req(fetcher, `${W}action=wbgetentities&ids=${hits.map((h) => h.id).join('%7C')}&props=claims&format=json&origin=*`);
    const out = [];
    for (const h of hits) {
      const c = ent?.entities?.[h.id]?.claims ?? {};
      const file = (c.P2910 ?? c.P154 ?? [])[0]?.mainsnak?.datavalue?.value;
      const site = c.P856?.[0]?.mainsnak?.datavalue?.value;
      // Sin logo guardado: el icono que la web oficial del programa ofrece para móviles.
      if (!file && site) { try { out.push({ ref: h.id, title: h.label, year: null, url: `${new URL(site).origin}/apple-touch-icon.png`, source: 'wikidata' }); } catch { /* web mal escrita */ } }
      if (file) out.push({ ref: h.id, title: h.label, year: null, url: `https://commons.wikimedia.org/wiki/Special:FilePath/${q(file.replace(/ /g, '_'))}?width=256`, source: 'wikidata' });
    }
    return out;
  },
  async ecured(item, fetcher) {
    const E = 'https://www.ecured.cu/api.php?';
    const s = await req(fetcher, `${E}action=query&list=search&srsearch=${q(item.title)}&srlimit=3&format=json&origin=*`);
    const out = [];
    for (const hit of s?.query?.search ?? []) {
      if (!titleMatches(item, { title: hit.title })) continue;
      const j = await req(fetcher, `${E}action=query&titles=${q(hit.title)}&prop=pageimages%7Cimages&piprop=original&format=json&origin=*`);
      const page = Object.values(j?.query?.pages ?? {})[0];
      let url = page?.original?.source ?? null;
      if (!url) {
        const img = (page?.images ?? []).map((i) => i.title.replace(/^[^:]+:/, ''))
          .find((n) => /\.(jpe?g|png|webp)$/i.test(n) && !/logo|icono|icon|bandera|escudo|flag/i.test(n));
        if (img) url = `https://www.ecured.cu/Especial:FilePath/${q(img.replace(/ /g, '_'))}`;
      }
      if (url) { out.push({ title: hit.title, year: null, url: url.startsWith('//') ? `https:${url}` : url, source: 'ecured' }); break; }
    }
    return out;
  },

  // Puente: el nombre (en español o en inglés) se busca en Wikidata, que guarda el ID de IMDb de cada película
  // y serie; con ese ID la carátula es exactamente la de ese título, sin confundir idiomas ni homónimos.
  async puente(item, fetcher) {
    const W = 'https://www.wikidata.org/w/api.php?';
    const s = await req(fetcher, `${W}action=wbsearchentities&search=${q(item.title)}&language=es&uselang=es&type=item&limit=7&format=json&origin=*`);
    const ids = (s?.search ?? []).map((h) => h.id).filter(Boolean);
    if (!ids.length) return [];
    const e = await req(fetcher, `${W}action=wbgetentities&ids=${ids.join('%7C')}&props=claims%7Clabels%7Caliases&languages=es%7Cen&format=json&origin=*`);
    const out = [];
    for (const id of ids) {
      const ent = e?.entities?.[id];
      const c = ent?.claims ?? {};
      const imdb = c.P345?.[0]?.mainsnak?.datavalue?.value;
      if (!/^tt\d+$/.test(imdb ?? '')) continue;
      const time = (c.P577 ?? c.P580)?.[0]?.mainsnak?.datavalue?.value?.time;
      const labels = [ent.labels?.es?.value, ent.labels?.en?.value, ...(ent.aliases?.es ?? []).map((a) => a.value), ...(ent.aliases?.en ?? []).map((a) => a.value)].filter(Boolean);
      const cand = { title: labels[0], alt: labels.slice(1), year: Number(/\d{4}/.exec(time ?? '')?.[0]) || null };
      if (!titleMatches(item, cand) || !yearMatches(item, cand)) continue;
      const j = await req(fetcher, `https://v3.sg.media-imdb.com/suggestion/x/${imdb}.json`);
      const img = (j?.d ?? []).find((d) => d.id === imdb)?.i?.imageUrl ?? j?.d?.[0]?.i?.imageUrl;
      if (img) { out.push({ ...cand, url: img.replace(/\._V1_.*\.jpg$/, '._V1_QL80_UX500_.jpg'), source: 'puente' }); break; }
      if (item.kind === 'series') {
        const t = await req(fetcher, `https://api.tvmaze.com/lookup/shows?imdb=${imdb}`);
        if (t?.image?.original) { out.push({ ...cand, ref: t.id, url: t.image.original, source: 'puente' }); break; }
      }
    }
    return out;
  },
  // Juegos de Switch: icono oficial de Nintendo según titledb (índice incluido), por Title ID o por nombre.
  async switch(item, fetcher) {
    const idx = await loadLocal(fetcher, 'data/switch-icons.json');
    if (!idx) return [];
    const url = (h) => `https://img-eshop.cdn.nintendo.net/i/${h}.jpg`;
    const byId = item.titleId && idx[item.titleId];
    if (byId) return [{ title: item.title, year: null, url: url(byId[1]), source: 'switch' }];
    const want = compact(item.title);
    const scored = [];
    for (const [name, h, y] of Object.values(idx)) {
      const c = { title: name.replace(/[™®]/g, ''), year: y || null };
      if (!titleMatches({ ...item, year: null }, c)) continue;
      scored.push({ ...c, url: url(h), source: 'switch', exact: compact(name) === want, len: name.length });
    }
    scored.sort((a, b) => b.exact - a.exact || a.len - b.len);
    return scored.slice(0, 5).map(({ exact, len, ...c }) => c);
  },
  // eShop de Nintendo Europa: títulos en español; imagen cuadrada del juego.
  async eshop(item, fetcher) {
    const j = await req(fetcher, `https://searching.nintendo-europe.com/es/select?q=${q(item.title)}&fq=type%3AGAME&rows=5&wt=json`);
    return (j?.response?.docs ?? [])
      .map((d) => ({ title: d.title, year: yearOf(d.dates_released_dts?.[0]), url: d.image_url_sq_s ?? d.image_url, source: 'eshop' }))
      .filter((c) => c.url);
  },
  // Programas: iconos a color de dashboard-icons (servidos por jsDelivr), por el nombre limpio del programa.
  async iconos(item, fetcher) {
    const slugs = await loadLocal(fetcher, 'data/icon-slugs.json');
    if (!slugs) return [];
    const byCompact = new Map(slugs.map((s) => [s.replace(/-/g, ''), s]));
    const name = programSearchName(item.title);
    const words = name.toLowerCase().split(/[\s.]+/).filter(Boolean);
    const tries = [compact(name), compact(name.replace(/\b(desktop|antivirus|solution|framework|setup|player)\b/gi, '')), compact(words[0]), compact(`${words[0]}${words[1] ?? ''}`)];
    const slug = tries.map((t) => byCompact.get(t)).find(Boolean);
    return slug ? [{ title: name, year: null, url: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/${slug}.png`, source: 'iconos' }] : [];
  },
  async tvmaze(item, fetcher) {
    const j = await req(fetcher, `https://api.tvmaze.com/search/shows?q=${q(item.title)}`);
    return (j ?? [])
      .map((r) => ({ ref: r.show?.id ?? undefined, title: r.show?.name, year: yearOf(r.show?.premiered), url: r.show?.image?.original, source: 'tvmaze' }))
      .filter((c) => c.url);
  },
  async wikipedia(item, fetcher, limit = 5, lang = 'en') {
    const es = lang === 'es';
    const source = es ? 'wikipedia-es' : 'wikipedia';
    const t = item.title.trim();
    const n = t.replace(/[\s-]+/g, '_');
    const plain = t.replace(/\s+/g, '_');
    const anime = item.collection === 'animes';
    const names = es ? [`${n}_(telenovela_cubana)`, `${n}_(telenovela)`, `${n}_(serie_de_televisión)`, plain] : {
      movie: [item.year && `${n}_(${item.year}_film)`, `${n}_(film)`, plain],
      series: anime ? [`${n}_(anime)`, `${n}_(TV_series)`, plain] : [`${n}_(TV_series)`, plain],
      game: [`${n}_(video_game)`, plain],
      program: [plain, `${n}_(software)`],
    }[item.kind]?.filter(Boolean) ?? [];
    const suffix = es ? ' telenovela cubana' : { movie: ' film', series: anime ? ' anime' : ' TV series', game: ' video game', program: ' software' }[item.kind] ?? '';
    const out = [];
    const tryName = async (name) => {
      const j = await req(fetcher, wikiBase(lang) + (name.includes('%') ? name : q(name).replace(/%28/g, '(').replace(/%29/g, ')')));
      const url = j?.originalimage?.source ?? j?.thumbnail?.source;
      if (url && j.type !== 'disambiguation') out.push({ title: j.title ?? name, year: Number(/\b(?:19|20)\d{2}\b/.exec(j.description ?? '')?.[0]) || null, url, source });
    };
    for (const name of names) {
      if (out.length >= limit) break;
      await tryName(name);
    }
    if (!out.length) {
      const s = await req(fetcher, `https://${lang}.wikipedia.org/w/rest.php/v1/search/title?q=${q(t + suffix)}&limit=3`);
      for (const p of s?.pages ?? []) {
        if (out.length >= limit) break;
        if (p.key) await tryName(p.key);
      }
    }
    return out;
  },
};

SOURCES['wikipedia-es'] = (item, fetcher, limit) => SOURCES.wikipedia(item, fetcher, limit, 'es');

export const SOURCE_NAMES = Object.keys(SOURCES);

export function coverSourcesFor(item) {
  if (item.kind === 'series') {
    if (item.collection === 'animes') return ['anilist', 'kitsu', 'shikimori', 'puente', 'wikipedia'];
    return item.collection === 'novelas' ? ['ecured', 'puente', 'wikipedia-es', 'tvmaze', 'imdb'] : ['puente', 'tvmaze', 'imdb', 'wikipedia-es', 'wikipedia'];
  }
  if (item.kind === 'movie') return ['puente', 'imdb', 'wikipedia-es', 'wikipedia'];
  if (item.kind === 'game') return ['switch', 'eshop', 'wikipedia', 'imdb', 'wikipedia-es'];
  if (item.kind === 'program') return ['iconos', 'wikidata'];
  return [];
}

export const coverSourceFor = (item) => coverSourcesFor(item)[0] ?? null;

// Solo se acepta un resultado si el nombre y el año cuadran con el título del listado.
const norm = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[,:-]?\s*(season|temporada|series|serie)\s*\d+/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();
function nameScore(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y || x.replace(/ /g, '') === y.replace(/ /g, '')) return 1;
  const A = new Set(x.split(' ')), B = new Set(y.split(' '));
  const common = [...A].filter((w) => B.has(w)).length;
  return common / Math.max(A.size, B.size);
}
export function titleMatches(item, c) {
  if (!c.title) return true;
  const mine = item.matchTitle ?? (item.kind === 'program' ? programSearchName(item.title) : item.title);
  return Math.max(...[c.title, ...(c.alt ?? [])].filter(Boolean).map((t) => nameScore(mine, t))) >= 0.5;
}
export function yearMatches(item, c) {
  if (!item.year || !c.year) return true;
  // Una serie puede venir de una temporada posterior: vale si empezó antes (o un año después como mucho).
  const nums = (item.seasons ?? []).map((x) => x.number ?? 1);
  const laterSeason = item.kind === 'series' && nums.length > 0 && Math.min(...nums) > 1;
  return laterSeason ? c.year <= item.year + 1 : Math.abs(c.year - item.year) <= 1;
}
function pick(list, item) {
  const ok = list.filter((c) => titleMatches(item, c) && yearMatches(item, c));
  if (!ok.length) return null;
  return (item.year && ok.find((c) => c.year === item.year)) || ok[0];
}

// Pista de la carpeta de arriba («Marvel's X-Men» → «X-Men»), sin palabras genéricas ni lo que ya dice el título.
const GENERIC = new Set(['peliculas', 'otras', 'sagas', 'saga', 'series', 'serie', 'cinematic', 'universe', 'universo', 'collection', 'coleccion', 'hd']);
const plainWord = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function folderHint(item) {
  const seg = item.path?.[item.path.length - 1];
  if (!seg) return null;
  const inTitle = new Set(String(item.title).split(/[\s:]+/).map(plainWord));
  let words = seg.replace(/'s\b/gi, '').split(/[\s:]+/).filter(Boolean)
    .filter((w) => !GENERIC.has(plainWord(w)) && !/^\d{4}(-\d{4})?$/.test(w) && !inTitle.has(plainWord(w)));
  if (words.length > 1) words = words.filter((w) => !/^(marvel|dc)$/i.test(w));
  return words.join(' ') || null;
}

// Primero con el nombre de la carpeta; luego con el del archivo (otro idioma); y por último con la carpeta de arriba.
function attemptsFor(item) {
  const list = [item];
  if (item.altTitle) list.push({ ...item, title: item.altTitle });
  const hint = folderHint(item);
  if (hint) list.push({ ...item, title: `${item.title} ${hint}`, matchTitle: item.title });
  return list;
}

export async function findCoverUrl(item, fetcher, opts = {}) {
  const [first, ...rest] = attemptsFor(item);
  const hit = await findCoverUrlFor(first, fetcher, opts);
  if (hit) return hit;
  for (const it of rest) {
    try { const h = await findCoverUrlFor(it, fetcher, opts); if (h) return h; } catch { /* sin respuesta: siguiente intento */ }
  }
  return null;
}

// Las fuentes se consultan de 3 en 3 a la vez (sin esperar a que responda la anterior), y gana la primera
// de la lista que dé un resultado válido: tan preciso como en orden, mucho más rápido con conexión lenta.
const WINDOW = 3;
async function findCoverUrlFor(item, fetcher, { skip, onResult } = {}) {
  const chain = coverSourcesFor(item).filter((n) => !skip?.(n));
  if (!coverSourcesFor(item).length) return null;
  const started = [];
  const start = (i) => {
    if (i >= chain.length || started[i]) return;
    started[i] = SOURCES[chain[i]](item, fetcher, 1).then((list) => ({ list }), (err) => ({ err }));
  };
  for (let i = 0; i < WINDOW; i++) start(i);
  let answered = false;
  for (let i = 0; i < chain.length; i++) {
    start(i);
    const name = chain[i];
    const r = await started[i];
    start(i + WINDOW);
    if (r.err) {
      if (r.err.status === 429) throw r.err;
      onResult?.(name, 'error', r.err);
      continue;
    }
    answered = true;
    const hit = pick(r.list, item);
    if (hit) {
      onResult?.(name, 'ok');
      return hit.ref ? { url: hit.url, source: name, ref: hit.ref } : { url: hit.url, source: name };
    }
    onResult?.(name, 'empty');
  }
  if (!answered && chain.length) throw new Error('sin-fuentes');
  return null;
}

// Foto de una temporada concreta (solo series de Marvel/DC/novelas; los animes usan la de la serie).
export async function findSeasonCover(item, number, fetcher) {
  if (item.kind !== 'series' || item.collection === 'animes' || number == null) return null;
  const j = await req(fetcher, `https://api.tvmaze.com/singlesearch/shows?q=${q(item.title)}&embed=seasons`);
  const okShow = j && titleMatches(item, { title: j.name });
  const hit = okShow && j?._embedded?.seasons?.find((x) => x.number === number && (x.image?.original ?? x.image?.medium));
  return hit ? { url: hit.image.original ?? hit.image.medium, source: 'tvmaze' } : null;
}

// Varias coincidencias de todas las fuentes, para elegir la carátula a mano.
export async function searchCandidates(item, fetcher) {
  const all = [];
  for (const it of attemptsFor(item)) {
    for (const name of coverSourcesFor(it)) {
      try { all.push(...(await SOURCES[name](it, fetcher, 5))); } catch { /* esa fuente no responde */ }
    }
  }
  const seen = new Set();
  return all.filter((c) => (seen.has(c.url) ? false : seen.add(c.url)))
    .map(({ ref, ...c }) => {
      // Si la fuente no da el año, a veces viene en el título («Logan (2017 film)»).
      const year = c.year ?? (Number(/\b(?:19|20)\d{2}\b/.exec(c.title ?? '')?.[0]) || null);
      return ref === undefined ? { ...c, year } : { ...c, year, ref };
    });
}

// Espacia las peticiones al mismo servidor (límites de uso de cada API).
export function createThrottledFetcher(base, gaps = {}) {
  const next = new Map();
  return async (url, opts) => {
    let host = '';
    try { host = new URL(url).host; } catch { /* archivo de la propia app */ }
    const gap = gaps[host] ?? 0;
    if (gap) {
      const now = Date.now();
      const at = Math.max(now, next.get(host) ?? 0);
      next.set(host, at + gap);
      if (at > now) await sleep(at - now);
    }
    return opts ? base(url, opts) : base(url);
  };
}

// Prueba cada fuente con un título conocido, para ver cuál responde desde esta red.
export async function testSources(fetcher) {
  const sample = {
    anilist: { collection: 'animes', kind: 'series', title: 'Naruto' },
    kitsu: { collection: 'animes', kind: 'series', title: 'Naruto' },
    shikimori: { collection: 'animes', kind: 'series', title: 'Naruto' },
    imdb: { collection: 'marvel', kind: 'movie', title: 'Iron Man', year: 2008 },
    puente: { collection: 'peliculas', kind: 'movie', title: 'Los Vengadores', year: 2012 },
    tvmaze: { collection: 'marvel', kind: 'series', title: 'Loki' },
    wikipedia: { collection: 'programas', kind: 'program', title: 'Firefox' },
    wikidata: { collection: 'programas', kind: 'program', title: 'Firefox' },
    eshop: { collection: 'juegos', kind: 'game', title: 'Mario Kart 8 Deluxe' },
    ecured: { collection: 'novelas', kind: 'series', title: 'Los Hijos de Pandora' },
    'wikipedia-es': { collection: 'novelas', kind: 'series', title: 'Tierra Brava' },
  };
  // Switch e iconos buscan en índices de la propia app: lo que se prueba es si llegan sus imágenes.
  const probe = {
    switch: 'https://img-eshop.cdn.nintendo.net/i/55e0720b1a064e28b5df173d30b343ecd91287dc86942f833ffbf979a7a66ec9.jpg',
    iconos: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/firefox.png',
  };
  return Promise.all(SOURCE_NAMES.map(async (source) => {
    const t0 = Date.now();
    try {
      if (probe[source]) {
        const r = await fetcher(probe[source]);
        if (!r.ok) throw new Error(`http-${r.status}`);
        return { source, ok: true, ms: Date.now() - t0 };
      }
      await SOURCES[source](sample[source], fetcher, 1);
      return { source, ok: true, ms: Date.now() - t0 };
    } catch (e) {
      return { source, ok: false, ms: Date.now() - t0, error: e.message };
    }
  }));
}

export async function downloadImage(url, fetcher) {
  const r = await fetcher(url);
  if (!r.ok) throw new Error(`imagen ${r.status}`);
  return r.blob();
}

export function createCoverQueue({
  fetcher, store, intervalMs = 0, retryMs = 5000, concurrency = 1,
  imageLoader = (url) => downloadImage(url, fetcher),
  onProgress = () => {}, onStored = () => {}, onSource = () => {},
}) {
  const pending = [];
  const seasonPending = [];
  const streak = new Map();
  const blockedUntil = new Map();
  let running = false, paused = false, done = 0, total = 0, busy = 0;

  // Un motor que no acierta nunca (p. ej. bloqueado o sin catálogo para tu país) deja de usarse en esta sesión.
  const tally = new Map();
  const useless = (name) => { const t = tally.get(name); return !!t && t.tries >= 8 && t.ok === 0; };
  const skip = (name) => (blockedUntil.get(name) ?? 0) > Date.now() || useless(name);
  function noteSource(name, status, err) {
    const t = tally.get(name) ?? { tries: 0, ok: 0 };
    t.tries++; if (status === 'ok') t.ok++;
    tally.set(name, t);
    if (status === 'error') {
      const n = (streak.get(name) ?? 0) + 1;
      streak.set(name, n);
      if (n >= 3) blockedUntil.set(name, Date.now() + 5 * 60 * 1000);
    } else streak.set(name, 0);
    onSource(name, status, err);
  }

  async function attempt(item) {
    let errored = false;
    const found = await findCoverUrl(item, fetcher, {
      skip,
      onResult: (n, s, e) => { if (s === 'error') errored = true; noteSource(n, s, e); },
    });
    return { found, errored };
  }

  async function process(item) {
    let r;
    try {
      try { r = await attempt(item); }
      catch (e) {
        if (e.status !== 429) throw e;
        await sleep(retryMs);
        r = await attempt(item);
      }
    } catch { return; } // sin red o límite repetido: se reintenta en otra ocasión
    let cover;
    if (r.found) {
      try { cover = { blob: await imageLoader(r.found.url, item), source: r.found.source, ...(r.found.ref ? { ref: r.found.ref } : {}) }; }
      catch { return; } // imagen rota: no se guarda nada
    } else {
      cover = r.errored ? { blob: null, source: 'none', retryAfter: Date.now() + 6 * 3600 * 1000 } : { blob: null, source: 'none' };
    }
    if ((await store.getCover(item.id))?.source === 'manual') return;
    await store.setCover(item.id, cover);
    if (cover.blob) onStored(item, cover);
  }

  async function processSeason({ item, number }) {
    const sid = `${item.id}#s${number}`;
    const c = await store.getCover(sid);
    if (c && !(c.source === 'none' && c.retryAfter && c.retryAfter < Date.now())) return;
    let found;
    try { found = await findSeasonCover(item, number, fetcher); } catch { return; }
    let cover = { blob: null, source: 'none' };
    if (found) {
      try { cover = { blob: await imageLoader(found.url), source: found.source }; } catch { return; }
    }
    await store.setCover(sid, cover);
    if (cover.blob) onStored({ ...item, id: sid }, cover);
  }

  async function worker() {
    while ((pending.length || seasonPending.length) && !paused) {
      if (pending.length) {
        await process(pending.shift());
        done++;
        onProgress({ done, total });
      } else await processSeason(seasonPending.shift());
      if (intervalMs) await sleep(intervalMs);
    }
  }

  async function loop() {
    if (running) return;
    running = true;
    await Promise.all(Array.from({ length: concurrency }, worker));
    running = false;
    if (pending.length && !paused) loop();
  }

  return {
    enqueue(items, { first = false } = {}) {
      busy++;
      (async () => {
        const front = [];
        for (const it of items) {
          if (!coverSourcesFor(it).length) continue;
          const at = pending.findIndex((p) => p.id === it.id);
          if (at >= 0) { if (first) front.push(...pending.splice(at, 1)); continue; }
          if (it.seasons?.length > 1 && it.collection !== 'animes') {
            for (const s of it.seasons) {
              if (s.number != null && !seasonPending.some((x) => x.item.id === it.id && x.number === s.number)) seasonPending.push({ item: it, number: s.number });
            }
          }
          const c = await store.getCover(it.id);
          const retry = c?.source === 'none' && c.retryAfter && c.retryAfter < Date.now();
          if (c && !retry) continue; // ya tiene carátula, 'none' definitivo o 'manual'
          (first ? front : pending).push(it);
          total++;
        }
        pending.unshift(...front);
      })().finally(() => { busy--; loop(); });
    },
    pause() { paused = true; },
    resume() { paused = false; loop(); },
    idle() {
      return new Promise((resolve) => {
        const check = () => (!running && !pending.length && !busy ? resolve() : setTimeout(check, 5));
        setTimeout(check, 5);
      });
    },
  };
}

// Estado de la carátula de un título, para la pantalla de Ajustes.
export function coverState(item, cover) {
  if (!coverSourcesFor(item).length) return 'generada';
  if (!cover) return 'pendiente';
  if (cover.source === 'none') return 'sin';
  return cover.source === 'manual' ? 'manual' : 'descargada';
}
