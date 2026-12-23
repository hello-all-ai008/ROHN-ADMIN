const DB_NAME = 'rohn-offline';
const DB_VERSION = 1;
const STORE = 'kv';
const MIGRATION_FLAG = 'migratedFromLocalStorage';

export const CACHE_KEYS = {
  pending: 'pendingSyncQueue',
  dead: 'deadLetterQueue',
  events: 'cachedEvents',
  lastSynced: 'lastSyncedTime',
  runners: (eventId) => `cachedRunners:${eventId}`,
  stations: (eventId) => `cachedStations:${eventId}`,
  categories: (eventId) => `cachedCategories:${eventId}`,
  categoryCheckpoints: (eventId) => `cachedCategoryCheckpoints:${eventId}`,
  synced: (eventId) => `cachedSynced:${eventId}`,
  routeMap: (eventId, categoryId) => `cachedRouteMap:${eventId}:${categoryId || 'event'}`,
};

const LS_PENDING = 'trail_pending_sync_queue';
const LS_DEAD = 'trail_dead_letter_queue';
const LS_EVENTS = 'trail_cached_events';
const LS_LAST_SYNCED = 'trail_last_synced_time';
const LS_PREFIXES = [
  ['trail_cached_runners_', CACHE_KEYS.runners],
  ['trail_cached_stations_', CACHE_KEYS.stations],
  ['trail_cached_categories_', CACHE_KEYS.categories],
  ['trail_cached_synced_', CACHE_KEYS.synced],
];

let dbPromise = null;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
  }
  return dbPromise;
}

async function withDb(run) {
  try {
    return await run(await openDb());
  } catch (err) {
    dbPromise = null;
    return run(await openDb());
  }
}

export function resetOfflineDbConnection() {
  dbPromise = null;
}

export async function idbGet(key) {
  return withDb((db) => requestToPromise(db.transaction(STORE, 'readonly').objectStore(STORE).get(key)));
}

export async function idbSet(key, value) {
  return withDb(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  });
}

export async function closeOfflineDbConnection() {
  if (!dbPromise) return;
  const db = await dbPromise;
  db.close();
  dbPromise = null;
}

function parseJson(raw, fallback) {
  if (raw == null || raw === '') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function listStorageKeys(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  return keys;
}

function mergeQueue(existing, incoming) {
  const base = Array.isArray(existing) ? existing : [];
  const extra = Array.isArray(incoming) ? incoming : [];
  const seen = new Set(base.map((item) => item?.id).filter(Boolean));
  const merged = [...base];
  extra.forEach((item) => {
    if (!item?.id || seen.has(item.id)) return;
    seen.add(item.id);
    merged.push(item);
  });
  return merged;
}

async function copyIfEmpty(key, value) {
  if (value == null) return;
  const current = await idbGet(key);
  if (current == null) await idbSet(key, value);
}

export async function migrateLocalStorageToIndexedDb(storage = globalThis.localStorage) {
  if (!storage) return { migrated: false };
  if (await idbGet(MIGRATION_FLAG)) return { migrated: false };

  const pendingRaw = storage.getItem(LS_PENDING);
  const deadRaw = storage.getItem(LS_DEAD);
  const eventsRaw = storage.getItem(LS_EVENTS);
  const pending = parseJson(pendingRaw, null);
  const dead = parseJson(deadRaw, null);
  const events = parseJson(eventsRaw, null);
  if (Array.isArray(pending)) {
    await idbSet(CACHE_KEYS.pending, mergeQueue(await idbGet(CACHE_KEYS.pending), pending));
  }
  if (Array.isArray(dead)) {
    await idbSet(CACHE_KEYS.dead, mergeQueue(await idbGet(CACHE_KEYS.dead), dead));
  }
  if (Array.isArray(events)) await copyIfEmpty(CACHE_KEYS.events, events);

  const lastSyncedRaw = storage.getItem(LS_LAST_SYNCED);
  if (lastSyncedRaw) {
    const lastSynced = parseInt(lastSyncedRaw, 10);
    if (!Number.isNaN(lastSynced)) await copyIfEmpty(CACHE_KEYS.lastSynced, lastSynced);
  }

  const keys = listStorageKeys(storage);
  const migratedCacheKeys = [];
  for (const key of keys) {
    const match = LS_PREFIXES.find(([prefix]) => key.startsWith(prefix));
    if (!match) continue;
    const eventId = key.slice(match[0].length);
    if (!eventId) continue;
    const raw = storage.getItem(key);
    const value = key.startsWith('trail_cached_synced_')
      ? parseInt(raw, 10)
      : parseJson(raw, null);
    if (value == null || Number.isNaN(value)) continue;
    await copyIfEmpty(match[1](eventId), value);
    migratedCacheKeys.push(key);
  }

  if (pendingRaw == null || Array.isArray(pending)) storage.removeItem(LS_PENDING);
  if (deadRaw == null || Array.isArray(dead)) storage.removeItem(LS_DEAD);
  if (eventsRaw == null || Array.isArray(events)) storage.removeItem(LS_EVENTS);
  storage.removeItem(LS_LAST_SYNCED);
  migratedCacheKeys.forEach((key) => storage.removeItem(key));

  await idbSet(MIGRATION_FLAG, true);
  return { migrated: true };
}
