// Almacenamiento local: colecciones, portadas y tema, sobre un KV (memoria o IndexedDB).

export function memoryAdapter() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? m.get(k) : undefined; },
    async set(k, v) { m.set(k, v); },
    async del(k) { m.delete(k); },
    async keys() { return [...m.keys()]; },
    async entries(prefix) { return [...m.entries()].filter(([k]) => k.startsWith(prefix)); },
  };
}

export function idbAdapter(dbName = 'app-listers') {
  const open = () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  let dbp = null;
  const run = async (mode, fn) => {
    dbp ??= open();
    const db = await dbp;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run('readwrite', (s) => s.put(v, k)).then(() => {}),
    del: (k) => run('readwrite', (s) => s.delete(k)).then(() => {}),
    keys: () => run('readonly', (s) => s.getAllKeys()),
    // Todas las claves que empiezan por prefix y sus valores, en una sola lectura (mucho más rápido al abrir).
    entries: async (prefix) => {
      dbp ??= open();
      const db = await dbp;
      return new Promise((resolve, reject) => {
        const tx = db.transaction('kv', 'readonly');
        const st = tx.objectStore('kv');
        const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
        const kr = st.getAllKeys(range), vr = st.getAll(range);
        tx.oncomplete = () => resolve(kr.result.map((k, i) => [k, vr.result[i]]));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    },
  };
}

export function createStore(kv) {
  // Lectura por prefijo en bloque; con un KV sin entries(), clave por clave.
  const entries = async (prefix) => (kv.entries ? kv.entries(prefix)
    : Promise.all((await kv.keys()).filter((k) => k.startsWith(prefix)).map(async (k) => [k, await kv.get(k)])));
  return {
    async saveCollection(key, items, meta) {
      await kv.set(`col:${key}`, { items, meta });
    },
    async loadCollection(key) {
      return (await kv.get(`col:${key}`)) ?? null;
    },
    async loadAll() {
      const out = {};
      for (const [k, v] of await entries('col:')) out[k.slice(4)] = v;
      return out;
    },
    async setCover(id, cover) {
      await kv.set(`cover:${id}`, cover);
    },
    async getCover(id) {
      return (await kv.get(`cover:${id}`)) ?? null;
    },
    async clearCover(id) {
      await kv.del(`cover:${id}`);
    },
    async loadAllCovers() {
      const out = {};
      for (const [k, v] of await entries('cover:')) out[k.slice(6)] = v;
      return out;
    },
    async clearAutoCovers() {
      for (const [id, c] of Object.entries(await this.loadAllCovers())) {
        if (c?.source !== 'manual') await kv.del(`cover:${id}`);
      }
    },
    async getFlag(name) {
      return (await kv.get(`flag:${name}`)) === true;
    },
    async setFlag(name) {
      await kv.set(`flag:${name}`, true);
    },
    async getTheme() {
      return (await kv.get('theme')) ?? 'dark';
    },
    async setTheme(t) {
      await kv.set('theme', t);
    },
    // Texto de cada parte del listado ({ part0, part1… }); los guardados antes como un solo texto valen como part0.
    async getParts(col) {
      const p = await kv.get(`parts:${col}`);
      if (p) return p;
      const raw = await kv.get(`raw:${col}`);
      return raw ? { part0: raw } : {};
    },
    async setParts(col, parts) { await kv.set(`parts:${col}`, parts); },
    async setRaw(col, text) { await kv.set(`raw:${col}`, text); },
    async getRaw(col) { return (await kv.get(`raw:${col}`)) ?? null; },
    async setDetails(id, d) { await kv.set(`det:${id}`, d); },
    async getDetails(id) { return (await kv.get(`det:${id}`)) ?? null; },
    async clearDetails(id) { await kv.del(`det:${id}`); },
    // Solo cuenta fichas de títulos que siguen en el catálogo (no las de eliminados o de listados viejos).
    async countDetails(ids = null) { return (await kv.keys()).filter((k) => k.startsWith('det:') && (!ids || ids.has(k.slice(4)))).length; },
    async getMeta(k, dflt = null) { return (await kv.get(`meta:${k}`)) ?? dflt; },
    async setMeta(k, v) { await kv.set(`meta:${k}`, v); },
    async getWanted() { return (await kv.get('wanted')) ?? []; },
    async setWanted(w) { await kv.set('wanted', w); },
    async getCustomCollections() { return (await kv.get('customCollections')) ?? []; },
    async setCustomCollections(c) { await kv.set('customCollections', c); },
    async getOverrides() { return (await kv.get('overrides')) ?? { deleted: [], moved: {} }; },
    async setOverrides(o) { await kv.set('overrides', o); },
    async getWatch() { return (await kv.get('watch')) ?? {}; },
    async setWatch(w) { await kv.set('watch', w); },
    async getFavs() { return (await kv.get('favs')) ?? []; },
    async setFavs(f) { await kv.set('favs', f); },
    async getNews() { return (await kv.get('news')) ?? {}; },
    async setNews(n) { await kv.set('news', n); },
    // Copia de seguridad: lo que no se puede volver a sacar de los listados ni de internet.
    async exportBackup(blobToText) {
      const covers = {};
      for (const [id, c] of Object.entries(await this.loadAllCovers())) {
        if (c?.source === 'manual' && c.blob) covers[id] = await blobToText(c.blob);
      }
      return { app: 'lister', version: 1, createdAt: Date.now(), theme: await this.getTheme(), watch: await this.getWatch(), favs: await this.getFavs(), covers };
    },
    async importBackup(data, textToBlob) {
      if (data?.app !== 'lister') throw new Error('no-es-copia');
      if (data.theme) await this.setTheme(data.theme);
      if (data.watch) await this.setWatch(data.watch);
      if (data.favs) await this.setFavs(data.favs);
      for (const [id, t] of Object.entries(data.covers ?? {})) await this.setCover(id, { blob: await textToBlob(t), source: 'manual' });
    },
  };
}
