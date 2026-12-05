import { decodeBytes, parseLst } from './parser.js';
import { buildCatalog, collectionFromFilename } from './catalog.js';
import { diffCollections } from './library.js';

// Lee, valida y solo entonces reemplaza la colección: si algo falla, no se toca lo anterior.
export async function importLst(file, store, chooseCollection) {
  let root;
  try {
    root = parseLst(decodeBytes(file.bytes)).root;
  } catch (e) {
    if (String(e.message).includes('no-es-listado')) return { ok: false, reason: 'no-es-listado' };
    throw e;
  }
  const collection = collectionFromFilename(file.name) ?? (await chooseCollection());
  if (!collection) return { ok: false, reason: 'cancelado' };
  const items = buildCatalog(root, collection);
  const news = diffCollections((await store.loadCollection(collection))?.items ?? null, items);
  await store.saveCollection(collection, items, { fileName: file.name, loadedAt: Date.now() });
  const all = await store.getNews();
  if (news.added.length || news.grown.length) all[collection] = news; else delete all[collection];
  await store.setNews(all);
  return { ok: true, collection, items: items.length, news };
}
