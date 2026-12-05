import { decodeBytes, parseLst } from './parser.js';
import { buildCatalogFromTexts, collectionFromFilename, partKey, CATALOG_VERSION } from './catalog.js';
import { diffCollections } from './library.js';

// Lee, valida y solo entonces reemplaza la colección: si algo falla, no se toca lo anterior.
export async function importLst(file, store, chooseCollection) {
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
  const parts = { ...(await store.getParts(collection)), [partKey(file.name)]: text };
  return saveParts(store, collection, parts, file.name);
}

// Construye la colección con todas sus partes, guarda novedades y el texto de cada parte.
export async function saveParts(store, collection, parts, fileName) {
  const keys = Object.keys(parts).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const sorted = Object.fromEntries(keys.map((k) => [k, parts[k]]));
  const items = buildCatalogFromTexts(keys.map((k) => parts[k]), collection);
  const news = diffCollections((await store.loadCollection(collection))?.items ?? null, items);
  await store.saveCollection(collection, items, { fileName, parts: keys.length, loadedAt: Date.now(), catalogVersion: CATALOG_VERSION });
  await store.setParts(collection, sorted);
  const all = await store.getNews();
  if (news.added.length || news.grown.length) all[collection] = news; else delete all[collection];
  await store.setNews(all);
  return { ok: true, collection, items: items.length, news };
}
