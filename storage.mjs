import {validateData, emptyData} from './core.mjs';

const DB_NAME = 'ahmet-pocket-ledger-v1';
let db;

export async function openStorage() {
  if (!globalThis.indexedDB) throw new Error('This browser does not provide local storage for this app. Try a regular browser tab.');
  db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('ledger');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Could not open local storage. Check your browser storage settings.'));
    request.onblocked = () => reject(new Error('Another tab is using an older version. Close it and reload this app.'));
  });
  db.onversionchange = () => db.close();
  return loadData();
}

export function loadData() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ledger', 'readonly');
    const request = tx.objectStore('ledger').get('current');
    let result;
    request.onsuccess = () => {
      try {
        const item = request.result;
        if (item && (!Number.isSafeInteger(item.revision) || item.revision < 1)) throw new Error('Invalid local revision.');
        result = item ? {revision: item.revision, data: validateData(item.data)} : {revision: 0, data: emptyData()};
      } catch { reject(new Error('Your saved ledger could not be read. It has not been replaced. Restore a valid backup in a fresh browser profile or contact the project maintainer.')); }
    };
    tx.oncomplete = () => result && resolve(result);
    tx.onerror = () => reject(new Error('Could not read your local ledger. Please reload.'));
    tx.onabort = () => reject(new Error('Reading the ledger was interrupted. Please reload.'));
  });
}

export function saveData(data, expectedRevision) {
  const checked = validateData(data);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ledger', 'readwrite');
    const store = tx.objectStore('ledger');
    const request = store.get('current');
    let reason;
    request.onsuccess = () => {
      const revision = request.result?.revision || 0;
      if (revision !== expectedRevision) {
        reason = new Error('This ledger changed in another tab. Reload before saving; your existing data is unchanged.');
        tx.abort();
        return;
      }
      store.put({revision: revision + 1, data: checked}, 'current');
    };
    tx.oncomplete = () => resolve({revision: expectedRevision + 1, data: checked});
    tx.onabort = () => reject(reason || new Error('Saving failed. Your previous ledger is unchanged. Check available browser storage.'));
    tx.onerror = () => { reason ||= new Error('Could not save your ledger. Your previous data is unchanged.'); };
  });
}
