// Guardado local: todo vive en IndexedDB, dentro de este navegador.
const Store = (() => {
  const opening = new Promise((ok, no) => {
    const r = indexedDB.open('revuelo', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('boards', { keyPath: 'id' });
      r.result.createObjectStore('assets', { keyPath: 'id' }).createIndex('board', 'board');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  opening.catch(() => {});
  async function run(store, mode, fn) {
    const db = await opening;
    return new Promise((ok, no) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  }
  return {
    boards: () => run('boards', 'readonly', s => s.getAll()),
    putBoard: b => run('boards', 'readwrite', s => s.put(b)),
    putAsset: a => run('assets', 'readwrite', s => s.put(a)),
    assets: board => run('assets', 'readonly', s => s.index('board').getAll(board)),
    delAsset: id => run('assets', 'readwrite', s => s.delete(id)),
    async delBoard(id) {
      for (const a of await this.assets(id)) await this.delAsset(a.id);
      await run('boards', 'readwrite', s => s.delete(id));
    },
  };
})();
