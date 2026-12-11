import { decodeBytes, parseLst } from './parser.js';
import { buildCatalogFromTexts, collectionFromFilename, partKey, CATALOG_VERSION } from './catalog.js';
import { diffCollections, matchRenamed } from './library.js';

// Lee, valida y solo entonces reemplaza la colección: si algo falla, no se toca lo anterior.
// decideReplace(colección, otras partes) → true: este archivo reemplaza TODO el listado de la colección
// (así no queda una parte vieja que repita títulos); false: solo su parte.
export async function importLst(file, store, chooseCollection, decideReplace = null) {
  let text;
  try {
    text = decodeBytes(file.bytes);
    parseLst(text);
  } catch (e) {
    if (String(e.message).includes('no-es-listado')) return { ok: false, reason: 'no-es-listado' };
    throw e;
  }
  const collection = collectionFromFilename(file.name) ?? (await chooseCollection());
  if (!collection) return { ok: false, reason: 'cancelado' };
  const key = partKey(file.name);
  const current = await store.getParts(collection);
  const others = Object.keys(current).filter((k) => k !== key);
  const replace = decideReplace ? await decideReplace(collection, others) : false;
  const parts = replace ? { [key]: text } : { ...current, [key]: text };
  return saveParts(store, collection, parts, file.name);
}

// Construye la colección con todas sus partes, guarda novedades y el texto de cada parte.
export async function saveParts(store, collection, parts, fileName) {
  const keys = Object.keys(parts).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const sorted = Object.fromEntries(keys.map((k) => [k, parts[k]]));
  const items = buildCatalogFromTexts(keys.map((k) => parts[k]), collection);
  const oldItems = (await store.loadCollection(collection))?.items ?? null;
  // Títulos renombrados: no son nuevos; lo que tenían (visto, favorito, carátula, ficha…) pasa al nombre nuevo.
  const renamed = oldItems ? matchRenamed(oldItems, items) : new Map();
  await migrateIds(store, renamed);
  const news = diffCollections(oldItems, items);
  const renamedTo = new Set(renamed.values());
  news.added = news.added.filter((a) => !renamedTo.has(a.id));
  await store.saveCollection(collection, items, { fileName, parts: keys.length, loadedAt: Date.now(), catalogVersion: CATALOG_VERSION });
  await store.setParts(collection, sorted);
  const all = await store.getNews();
  if (news.added.length || news.grown.length) all[collection] = news; else delete all[collection];
  await store.setNews(all);
  return { ok: true, collection, items: items.length, news, renamed: renamed.size, renamedMap: renamed };
}

// Pasa a los ids nuevos lo guardado de cada título renombrado: visto, favoritos, carátula, ficha y movidos/quitados.
export async function migrateIds(store, map) {
  if (!map?.size) return;
  const to = (id) => map.get(id) ?? id;
  const watch = await store.getWatch();
  await store.setWatch(Object.fromEntries(Object.entries(watch).map(([k, v]) => [to(k), v])));
  await store.setFavs([...new Set((await store.getFavs()).map(to))]);
  for (const [o, n] of map) {
    const c = await store.getCover(o);
    if (c && !(await store.getCover(n))) await store.setCover(n, c);
    if (c) await store.clearCover(o);
    const d = await store.getDetails(o);
    if (d && !(await store.getDetails(n))) await store.setDetails(n, d);
    if (d) await store.clearDetails(o);
  }
  const eps = await store.getMeta('episodes', {});
  await store.setMeta('episodes', Object.fromEntries(Object.entries(eps).map(([k, v]) => [to(k), v])));
  const ov = await store.getOverrides();
  await store.setOverrides({ ...ov, deleted: (ov.deleted ?? []).map(to), moved: Object.fromEntries(Object.entries(ov.moved ?? {}).map(([k, v]) => [to(k), v])) });
}
