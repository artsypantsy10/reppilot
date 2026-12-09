// Lokale Datenbank (IndexedDB).
//
// Sync-fähiges Design:
//  - Jeder Datensatz hat eine weltweit eindeutige ID (UUID), createdAt, updatedAt und rev.
//  - Löschen ist ein "Soft Delete" (deletedAt wird gesetzt), damit ein späterer
//    Cloud-Sync Löschungen an andere Geräte weitergeben kann.
//  - Konflikte lassen sich per "neuestes updatedAt gewinnt" auflösen (siehe importAll).

import { nowISO } from './util.js';

const DB_NAME = 'reppilot';
export const DB_VERSION = 1;

/** Stores, die synchronisiert/exportiert werden. */
export const SYNC_STORES = ['exercises', 'workouts', 'plan', 'sessions', 'records', 'bodyMetrics'];

// Jede Version bekommt eine eigene Migration. Spätere Schritte hängen hier v2, v3 … an.
const MIGRATIONS = {
  1(db) {
    const ex = db.createObjectStore('exercises', { keyPath: 'id' });
    ex.createIndex('updatedAt', 'updatedAt');

    const wo = db.createObjectStore('workouts', { keyPath: 'id' });
    wo.createIndex('updatedAt', 'updatedAt');

    const pl = db.createObjectStore('plan', { keyPath: 'id' });
    pl.createIndex('date', 'date');
    pl.createIndex('updatedAt', 'updatedAt');

    // Für Schritt 2–4 bereits angelegt (Trainingseinheiten, Rekorde, Körperdaten):
    const se = db.createObjectStore('sessions', { keyPath: 'id' });
    se.createIndex('startedAt', 'startedAt');
    se.createIndex('updatedAt', 'updatedAt');

    const re = db.createObjectStore('records', { keyPath: 'id' });
    re.createIndex('exerciseId', 'exerciseId');
    re.createIndex('updatedAt', 'updatedAt');

    const bm = db.createObjectStore('bodyMetrics', { keyPath: 'id' });
    bm.createIndex('date', 'date');
    bm.createIndex('updatedAt', 'updatedAt');

    db.createObjectStore('settings', { keyPath: 'key' });
  },
};

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('Dieser Browser unterstützt keine lokale Datenbank (IndexedDB).'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (let v = e.oldVersion + 1; v <= DB_VERSION; v++) MIGRATIONS[v]?.(db);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        location.reload();
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Datenbank blockiert – bitte andere geöffnete Tabs der App schließen.'));
  });
  return dbPromise;
}

/** Führt fn(store) in einer Transaktion aus und wartet, bis sie abgeschlossen ist. */
async function run(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    let result;
    const r = fn(store);
    if (r && 'onsuccess' in r) r.onsuccess = () => (result = r.result);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Speichern abgebrochen.'));
  });
}

export async function getAll(storeName, { includeDeleted = false } = {}) {
  const all = (await run(storeName, 'readonly', (s) => s.getAll())) || [];
  return includeDeleted ? all : all.filter((r) => !r.deletedAt);
}

export function get(storeName, id) {
  return run(storeName, 'readonly', (s) => s.get(id));
}

/** Speichert einen Datensatz und pflegt Zeitstempel + Revision. */
export async function put(storeName, rec) {
  const now = nowISO();
  const r = { ...rec, createdAt: rec.createdAt || now, updatedAt: now, rev: (rec.rev || 0) + 1 };
  await run(storeName, 'readwrite', (s) => s.put(r));
  return r;
}

/** Speichert unverändert (für Import/Sync – Zeitstempel bleiben erhalten). */
export function putRaw(storeName, rec) {
  return run(storeName, 'readwrite', (s) => s.put(rec));
}

export async function softDelete(storeName, id) {
  const rec = await get(storeName, id);
  if (!rec || rec.deletedAt) return null;
  return put(storeName, { ...rec, deletedAt: nowISO() });
}

export async function getSetting(key, fallback = null) {
  const rec = await run('settings', 'readonly', (s) => s.get(key));
  return rec ? rec.value : fallback;
}

export function setSetting(key, value) {
  return run('settings', 'readwrite', (s) => s.put({ key, value, updatedAt: nowISO() }));
}

// ---------- Export / Import (JSON-Backup) ----------

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

function dataURLToBlob(dataURL) {
  const [head, b64] = dataURL.split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function serializeRecord(r) {
  const out = { ...r };
  for (const [k, v] of Object.entries(r)) {
    if (v instanceof Blob) out[k] = { __blob: await blobToDataURL(v) };
  }
  return out;
}

function deserializeRecord(r) {
  const out = { ...r };
  for (const [k, v] of Object.entries(r)) {
    if (v && typeof v === 'object' && typeof v.__blob === 'string') out[k] = dataURLToBlob(v.__blob);
  }
  return out;
}

export async function exportAll() {
  const data = {};
  for (const s of SYNC_STORES) {
    const recs = await getAll(s, { includeDeleted: true });
    data[s] = await Promise.all(recs.map(serializeRecord));
  }
  return { app: 'RepPilot', format: 1, schemaVersion: DB_VERSION, exportedAt: nowISO(), data };
}

/**
 * Führt ein Backup mit den vorhandenen Daten zusammen.
 * Regel (wie bei einem späteren Sync): Pro ID gewinnt der Datensatz mit dem neueren updatedAt.
 */
export async function importAll(json) {
  if (!json || json.app !== 'RepPilot' || typeof json.data !== 'object') {
    throw new Error('Das ist keine gültige RepPilot-Sicherung.');
  }
  if ((json.schemaVersion || 1) > DB_VERSION) {
    throw new Error('Die Sicherung stammt aus einer neueren App-Version. Bitte zuerst die App aktualisieren.');
  }
  const stats = { added: 0, updated: 0, skipped: 0 };
  for (const s of SYNC_STORES) {
    for (const raw of json.data[s] || []) {
      if (!raw || typeof raw.id !== 'string') continue;
      const rec = deserializeRecord(raw);
      const existing = await get(s, rec.id);
      if (!existing) {
        await putRaw(s, rec);
        stats.added++;
      } else if ((rec.updatedAt || '') > (existing.updatedAt || '')) {
        await putRaw(s, rec);
        stats.updated++;
      } else {
        stats.skipped++;
      }
    }
  }
  return stats;
}
