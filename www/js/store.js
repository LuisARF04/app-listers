// Almacenamiento local: colecciones, portadas y tema, sobre un KV (memoria o IndexedDB).

export function memoryAdapter() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? m.get(k) : undefined; },
    async set(k, v) { m.set(k, v); },
    async del(k) { m.delete(k); },
    async keys() { return [...m.keys()]; },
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
  };
}

export function createStore(kv) {
  return {
    async saveCollection(key, items, meta) {
      await kv.set(`col:${key}`, { items, meta });
    },
    async loadCollection(key) {
      return (await kv.get(`col:${key}`)) ?? null;
    },
    async loadAll() {
      const out = {};
      for (const k of await kv.keys()) {
        if (!k.startsWith('col:')) continue;
        out[k.slice(4)] = await kv.get(k);
      }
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
      for (const k of await kv.keys()) {
        if (k.startsWith('cover:')) out[k.slice(6)] = await kv.get(k);
      }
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
  };
}
