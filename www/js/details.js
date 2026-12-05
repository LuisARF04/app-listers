// Fichas con más datos: sinopsis, géneros y datos según el tipo de título.
// Mismas fuentes gratuitas que las carátulas; se guardan en el teléfono para verlas sin internet.
import { req, titleMatches, yearMatches, programSearchName } from './covers.js';
import { episodeRanges } from './catalog.js';

const q = encodeURIComponent;
const W = 'https://www.wikidata.org/w/api.php?';
const E = 'https://www.ecured.cu/api.php?';
const yearOf = (d) => (d ? Number(String(d).replace(/^\+/, '').slice(0, 4)) || null : null);
const stripHtml = (t) => String(t ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
const sentence = (t) => { const x = String(t).trim(); return x ? `${x.charAt(0).toUpperCase()}${x.slice(1)}${/[.!?]$/.test(x) ? '' : '.'}` : ''; };

const STATUS = {
  Running: 'En emisión', Ended: 'Finalizada', 'To Be Determined': 'Por confirmar', 'In Development': 'En desarrollo',
  FINISHED: 'Finalizada', RELEASING: 'En emisión', NOT_YET_RELEASED: 'Próximamente', CANCELLED: 'Cancelada', HIATUS: 'En pausa',
};
// La descripción corta de Wikipedia tiene que encajar con el tipo de título (si no, puede ser el personaje o el libro).
const KIND_DESC = {
  movie: /film|pel[ií]cula|movie/i,
  series: /series|serie|anime|telenovela|televis|sitcom|show/i,
  game: /game|videojuego|juego/i,
  program: /./,
};

function wikiNames(item, lang) {
  const raw = item.kind === 'program' ? programSearchName(item.title) : item.title.trim();
  const n = raw.replace(/[\s-]+/g, '_');
  const plain = raw.replace(/\s+/g, '_');
  const y = item.year;
  const anime = item.collection === 'animes';
  const novela = item.collection === 'novelas';
  if (lang === 'es') {
    return {
      movie: [y && `${n}_(película_de_${y})`, `${n}_(película)`, plain],
      series: novela ? [`${n}_(telenovela_cubana)`, `${n}_(telenovela)`, plain]
        : anime ? [`${n}_(anime)`, `${n}_(serie_de_anime)`, plain] : [`${n}_(serie_de_televisión)`, plain],
      game: [`${n}_(videojuego)`, plain],
      program: [plain, `${n}_(software)`],
    }[item.kind]?.filter(Boolean) ?? [];
  }
  return {
    movie: [y && `${n}_(${y}_film)`, `${n}_(film)`, plain],
    series: anime ? [`${n}_(anime)`, `${n}_(TV_series)`, plain] : [`${n}_(TV_series)`, plain],
    game: [`${n}_(video_game)`, plain],
    program: [plain, `${n}_(software)`],
  }[item.kind]?.filter(Boolean) ?? [];
}

export function refFromCover(c) {
  if (!c?.ref) return null;
  return c.source === 'manual' ? (c.refSource ? { source: c.refSource, id: c.ref } : null) : { source: c.source, id: c.ref };
}

export async function fetchDetails(item, ref, fetcher) {
  const d = await fetchDetailsFor(item, ref, fetcher);
  if (!d.empty || !item.altTitle) return d;
  // Nada con el nombre de la carpeta: se prueba con el del archivo.
  try { return await fetchDetailsFor({ ...item, title: item.altTitle }, ref, fetcher); } catch { return d; }
}

async function fetchDetailsFor(item, ref, fetcher) {
  let answered = 0, errors = 0;
  const get = async (url, opts) => {
    try { const j = await req(fetcher, url, opts); answered++; return j; }
    catch { errors++; return null; }
  };
  const d = { synopsis: null, synopsisLang: null, genres: [], facts: [], score: null, episodes: { total: null, bySeason: null }, sources: [] };
  const fact = (label, value) => { if (value != null && value !== '' && !d.facts.some(([l]) => l === label)) d.facts.push([label, String(value)]); };
  const source = (s) => { if (!d.sources.includes(s)) d.sources.push(s); };
  const synopsis = (text, lang, src) => { if (!d.synopsis && text) { d.synopsis = text; d.synopsisLang = lang; source(src); } };

  async function wikiSummary(lang, title) {
    const names = title ? [title.replace(/ /g, '_')] : wikiNames(item, lang);
    for (const name of names) {
      const j = await get(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${q(name).replace(/%28/g, '(').replace(/%29/g, ')')}`);
      if (!j || j.type !== 'standard' || !j.extract) continue;
      const mine = item.kind === 'program' ? { ...item, title: programSearchName(item.title) } : item;
      if (!title && (!titleMatches(mine, { title: j.title }) || !KIND_DESC[item.kind]?.test(j.description ?? ''))) continue;
      return { extract: j.extract, qid: j.wikibase_item ?? null };
    }
    return null;
  }

  async function wikidata(qid, kind) {
    const ent = (await get(`${W}action=wbgetentities&ids=${q(qid)}&props=claims%7Cdescriptions%7Csitelinks&languages=es%7Cen&format=json&origin=*`))?.entities?.[qid];
    if (!ent) return null;
    const c = ent.claims ?? {};
    const val = (p) => (c[p] ?? []).map((x) => x.mainsnak?.datavalue?.value).filter((v) => v != null);
    const ids = (p, max) => val(p).map((v) => v.id).filter(Boolean).slice(0, max);
    const want = kind === 'movie' ? { 'Dirección': ids('P57', 2), Reparto: ids('P161', 5) }
      : kind === 'game' ? { Desarrollador: ids('P178', 2), Distribuidora: ids('P123', 2) }
      : kind === 'program' ? { Desarrollador: ids('P178', 2), Licencia: ids('P275', 1) } : {};
    const genreIds = kind === 'program' ? [] : ids('P136', 3);
    const all = [...new Set([...Object.values(want).flat(), ...genreIds])];
    const labels = {};
    if (all.length) {
      const l = await get(`${W}action=wbgetentities&ids=${all.map(q).join('%7C')}&props=labels&languages=es%7Cen&format=json&origin=*`);
      for (const [id, e] of Object.entries(l?.entities ?? {})) labels[id] = e.labels?.es?.value ?? e.labels?.en?.value;
    }
    source('Wikidata');
    for (const [label, list] of Object.entries(want)) fact(label, list.map((id) => labels[id]).filter(Boolean).join(', '));
    const dur = val('P2047')[0]?.amount;
    if (kind === 'movie' && dur) fact('Duración', `${Math.round(Number(dur))} min`);
    if (kind === 'game') fact('Lanzamiento', yearOf(val('P577')[0]?.time));
    if (kind === 'program') fact('Web', val('P856')[0]);
    for (const g of genreIds) if (labels[g] && !d.genres.includes(labels[g])) d.genres.push(labels[g]);
    return { description: ent.descriptions?.es?.value ?? ent.descriptions?.en?.value ?? null, descLang: ent.descriptions?.es ? 'es' : 'en',
      eswiki: ent.sitelinks?.eswiki?.title ?? null, enwiki: ent.sitelinks?.enwiki?.title ?? null };
  }

  async function tvmaze() {
    const show = ref?.source === 'tvmaze'
      ? await get(`https://api.tvmaze.com/shows/${q(ref.id)}?embed=episodes`)
      : await get(`https://api.tvmaze.com/singlesearch/shows?q=${q(item.title)}&embed=episodes`);
    if (!show || (ref?.source !== 'tvmaze' && (!titleMatches(item, { title: show.name }) || !yearMatches(item, { year: yearOf(show.premiered) })))) return;
    source('TVMaze');
    fact('Cadena', show.network?.name ?? show.webChannel?.name);
    fact('Estado', STATUS[show.status] ?? show.status);
    for (const g of show.genres ?? []) if (!d.genres.includes(g)) d.genres.push(g);
    if (show.rating?.average) d.score = show.rating.average;
    const by = {};
    for (const e of show._embedded?.episodes ?? []) if (e.number != null) by[e.season] = (by[e.season] ?? 0) + 1;
    if (Object.keys(by).length) d.episodes.bySeason = by;
    synopsis(stripHtml(show.summary), 'en', 'TVMaze');
  }

  async function anilist() {
    const fields = 'id title{romaji english} startDate{year} description(asHtml:false) genres episodes status averageScore studios(isMain:true){nodes{name}}';
    const byId = ref?.source === 'anilist';
    const body = JSON.stringify(byId
      ? { query: `query($id:Int){Page(perPage:1){media(id:$id,type:ANIME){${fields}}}}`, variables: { id: ref.id } }
      : { query: `query($s:String){Page(perPage:5){media(search:$s,type:ANIME){${fields}}}}`, variables: { s: item.title } });
    const j = await get('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body });
    const m = (j?.data?.Page?.media ?? []).find((x) => byId || (titleMatches(item, { title: x.title?.english ?? x.title?.romaji, alt: [x.title?.romaji] }) && yearMatches(item, { year: x.startDate?.year })));
    if (!m) return;
    source('AniList');
    fact('Estudio', m.studios?.nodes?.map((s) => s.name).join(', '));
    fact('Estado', STATUS[m.status] ?? m.status);
    fact('Episodios', m.episodes);
    for (const g of m.genres ?? []) if (!d.genres.includes(g)) d.genres.push(g);
    if (m.averageScore) d.score = m.averageScore / 10;
    if (m.episodes) d.episodes.total = m.episodes;
    return stripHtml(m.description);
  }

  async function ecured() {
    const s = await get(`${E}action=query&list=search&srsearch=${q(item.title)}&srlimit=3&format=json&origin=*`);
    const hit = (s?.query?.search ?? []).find((h) => titleMatches(item, { title: h.title }));
    if (!hit) return;
    const wt = (await get(`${E}action=parse&page=${q(hit.title)}&prop=wikitext&format=json&origin=*`))?.parse?.wikitext?.['*'];
    if (!wt) return;
    const clean = (t) => t.replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/\{\{[^{}]*\}\}/g, '')
      .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').trim();
    const params = {};
    for (const m of wt.matchAll(/^\|\s*([^=\n]+?)\s*=\s*(.+)$/gm)) {
      params[m[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '')] = clean(m[2]);
    }
    source('EcuRed');
    fact('Canal', params.canal ?? params.cadena);
    const eps = Number((params.numepisodios ?? params.episodios ?? params.capitulos ?? params.numcapitulos ?? params.noepisodios ?? '').match(/\d+/)?.[0]);
    if (eps) { fact('Capítulos', eps); d.episodes.total = eps; }
    const sec = /==\s*Sinopsis\s*==([\s\S]*?)(?:\n==|$)/i.exec(wt)?.[1];
    const intro = wt.replace(/\{\{[\s\S]*?\n\}\}/, '').split(/\n==/)[0];
    synopsis(clean(sec ?? intro).replace(/\n{2,}/g, '\n\n'), 'es', 'EcuRed');
  }

  const anime = item.collection === 'animes';
  if (item.kind === 'series') {
    if (item.collection === 'novelas') await ecured();
    const es = await wikiSummary('es');
    if (es) synopsis(es.extract, 'es', 'Wikipedia');
    if (anime) synopsis(await anilist(), 'en', 'AniList');
    else await tvmaze();
    if (!d.synopsis) { const en = await wikiSummary('en'); if (en) synopsis(en.extract, 'en', 'Wikipedia'); }
  } else if (item.kind === 'movie' || item.kind === 'game') {
    const w = (await wikiSummary('es')) ?? null;
    if (w) synopsis(w.extract, 'es', 'Wikipedia');
    const w2 = w ? null : await wikiSummary('en');
    if (w2) synopsis(w2.extract, 'en', 'Wikipedia');
    const qid = (w ?? w2)?.qid;
    if (qid) await wikidata(qid, item.kind);
  } else if (item.kind === 'program') {
    let qid = ref?.source === 'wikidata' ? ref.id : null;
    if (!qid) {
      const name = programSearchName(item.title);
      const s = await get(`${W}action=wbsearchentities&search=${q(name)}&language=en&limit=5&format=json&origin=*`);
      qid = (s?.search ?? []).find((h) => titleMatches({ title: name }, { title: h.label }))?.id ?? null;
    }
    const info = qid ? await wikidata(qid, 'program') : null;
    const page = info?.eswiki ? await wikiSummary('es', info.eswiki) : null;
    if (page) synopsis(page.extract, 'es', 'Wikipedia');
    else if (info?.description) synopsis(sentence(info.description), info.descLang, 'Wikidata');
  }

  if (!answered && errors) throw new Error('sin-fuentes');
  const empty = !d.synopsis && !d.facts.length && !d.genres.length && !d.episodes.total && !d.episodes.bySeason;
  if (empty) return { empty: true, ...(errors ? { retryAfter: Date.now() + 6 * 3600 * 1000 } : {}) };
  return d;
}

const expand = (ranges) => {
  const out = [];
  for (const r of ranges ?? []) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(r);
    if (!m) continue;
    for (let n = Number(m[1]); n <= Number(m[2] ?? m[1]); n++) out.push(n);
  }
  return out;
};

// Episodios que tienes frente a los que tiene de verdad la temporada. «Faltan …» solo si la numeración cuadra.
export function seasonEpisodes(item, season, det) {
  const ep = det?.episodes;
  if (!ep) return null;
  let total = null;
  if (item.collection === 'animes') total = item.seasons.length === 1 ? ep.total : null;
  else if (season.number != null) total = ep.bySeason?.[season.number] ?? null;
  else if (item.seasons.length === 1) total = ep.total ?? (ep.bySeason && Object.keys(ep.bySeason).length === 1 ? Object.values(ep.bySeason)[0] : null);
  if (!total) return null;
  const owned = expand(season.ranges);
  if (!owned.length || Math.max(...owned) > total) return { have: season.episodes, total, missing: null };
  const have = new Set(owned);
  const missing = [];
  for (let n = 1; n <= total; n++) if (!have.has(n)) missing.push(n);
  return { have: season.episodes, total, missing: episodeRanges(missing) };
}

export function createDetailsQueue({ fetcher, store, concurrency = 2, onStored = () => {} }) {
  const pending = [];
  let running = 0, busy = 0;
  async function process(item) {
    let d;
    try { d = await fetchDetails(item, refFromCover(await store.getCover(item.id)), fetcher); } catch { return; }
    d.fetchedAt = Date.now();
    await store.setDetails(item.id, d);
    if (!d.empty) onStored(item, d);
  }
  async function worker() {
    running++;
    while (pending.length) await process(pending.shift());
    running--;
  }
  const kick = () => { while (running < concurrency && pending.length) worker(); };
  return {
    enqueue(items, { first = false } = {}) {
      busy++;
      (async () => {
        const front = [];
        for (const it of items) {
          if (it.kind === 'tool') continue;
          const at = pending.findIndex((p) => p.id === it.id);
          if (at >= 0) { if (first) front.push(...pending.splice(at, 1)); continue; }
          const d = await store.getDetails(it.id);
          if (d && !(d.retryAfter && d.retryAfter < Date.now())) continue;
          (first ? front : pending).push(it);
        }
        pending.unshift(...front);
      })().finally(() => { busy--; kick(); });
    },
    idle() {
      return new Promise((resolve) => {
        const check = () => (!running && !pending.length && !busy ? resolve() : setTimeout(check, 5));
        setTimeout(check, 5);
      });
    },
  };
}
