/** Sparade omgångar i webbläsarens databas. Uppgifterna i listan ligger skilda från själva spelen, så att listan går fort att visa. */
const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let db = null;
async function open() {
  if (db) return db; const r = indexedDB.open('transporteria', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data'); };
  db = await wait(r); db.onversionchange = () => { db.close(); db = null; }; db.onclose = () => { db = null; }; return db;
}
/** Ändrar båda tabellerna i ett svep: antingen sparas allt eller inget. */
async function write(run) {
  const t = (await open()).transaction(['meta', 'data'], 'readwrite');
  return new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); run(t.objectStore('meta'), t.objectStore('data')); });
}
export const listSaves = async () => (await wait((await open()).transaction('meta').objectStore('meta').getAll())).sort((a, b) => b.at - a.at);
export const readSave = async id => wait((await open()).transaction('data').objectStore('data').get(id));
export const writeSave = (meta, data) => write((m, d) => { m.put(meta); d.put(data, meta.id); });
export const removeSave = id => write((m, d) => { m.delete(id); d.delete(id); });
