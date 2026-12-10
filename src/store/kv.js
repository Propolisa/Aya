// A few values this browser keeps for Aya in IndexedDB, which holds what localStorage cannot: a folder's handle.
let opened;
const db = () => (opened ??= new Promise((done, fail) => {
  const r = indexedDB.open('aya', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
}));
export const recall = async (key) => {
  const got = (await db()).transaction('kv').objectStore('kv').get(key);
  return new Promise((done, fail) => { got.onsuccess = () => done(got.result); got.onerror = () => fail(got.error); });
};
// a value changed in one transaction, so windows changing it at once lose nothing
export const update = async (key, change) => {
  const tx = (await db()).transaction('kv', 'readwrite'), store = tx.objectStore('kv'), got = store.get(key);
  got.onsuccess = () => store.put(change(got.result), key);
  return new Promise((done, fail) => { tx.oncomplete = () => done(); tx.onerror = () => fail(tx.error); });
};
