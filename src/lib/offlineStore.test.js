import { beforeEach, describe, expect, test } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  CACHE_KEYS,
  closeOfflineDbConnection,
  idbGet,
  idbSet,
  migrateLocalStorageToIndexedDb,
  resetOfflineDbConnection,
} from './offlineStore';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    key: (index) => [...map.keys()][index] ?? null,
    get length() { return map.size; },
  };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetOfflineDbConnection();
});

describe('offlineStore', () => {
  test('round-trips a value through IndexedDB', async () => {
    await idbSet(CACHE_KEYS.pending, [{ id: 'scan_1', bib: '1001' }]);
    await expect(idbGet(CACHE_KEYS.pending)).resolves.toEqual([{ id: 'scan_1', bib: '1001' }]);
  });

  test('returns undefined for a missing key', async () => {
    await expect(idbGet('missing')).resolves.toBeUndefined();
  });

  test('reopens IndexedDB after the cached connection is closed', async () => {
    await idbSet(CACHE_KEYS.pending, [{ id: 'scan_1', bib: '1001' }]);
    await closeOfflineDbConnection();
    await expect(idbGet(CACHE_KEYS.pending)).resolves.toEqual([{ id: 'scan_1', bib: '1001' }]);
    await idbSet(CACHE_KEYS.pending, [{ id: 'scan_2', bib: '1002' }]);
    await expect(idbGet(CACHE_KEYS.pending)).resolves.toEqual([{ id: 'scan_2', bib: '1002' }]);
  });
});

describe('migrateLocalStorageToIndexedDb', () => {
  test('moves pending and dead-letter scans out of localStorage without dropping items', async () => {
    const storage = memoryStorage({
      trail_pending_sync_queue: JSON.stringify([{ id: 'scan_a', bib: '1001', type: 'CP' }]),
      trail_dead_letter_queue: JSON.stringify([{ id: 'scan_b', bib: '1002', type: 'FINISH', attempts: 20 }]),
      trail_cached_events: JSON.stringify([{ id: 'evt-1', name: 'Mae Khaning' }]),
      'trail_cached_runners_evt-1': JSON.stringify([{ id: 'r1', bib: '1001' }]),
      'trail_cached_stations_evt-1': JSON.stringify([{ id: 'a1', name: 'A1' }]),
      'trail_cached_categories_evt-1': JSON.stringify([{ id: 'c1', name: 'MKT10' }]),
      trail_last_synced_time: '1700000000000',
    });

    const result = await migrateLocalStorageToIndexedDb(storage);

    expect(result.migrated).toBe(true);
    await expect(idbGet(CACHE_KEYS.pending)).resolves.toEqual([{ id: 'scan_a', bib: '1001', type: 'CP' }]);
    await expect(idbGet(CACHE_KEYS.dead)).resolves.toEqual([{ id: 'scan_b', bib: '1002', type: 'FINISH', attempts: 20 }]);
    await expect(idbGet(CACHE_KEYS.events)).resolves.toEqual([{ id: 'evt-1', name: 'Mae Khaning' }]);
    await expect(idbGet(CACHE_KEYS.runners('evt-1'))).resolves.toEqual([{ id: 'r1', bib: '1001' }]);
    await expect(idbGet(CACHE_KEYS.stations('evt-1'))).resolves.toEqual([{ id: 'a1', name: 'A1' }]);
    await expect(idbGet(CACHE_KEYS.categories('evt-1'))).resolves.toEqual([{ id: 'c1', name: 'MKT10' }]);
    await expect(idbGet(CACHE_KEYS.lastSynced)).resolves.toBe(1700000000000);
    expect(storage.getItem('trail_pending_sync_queue')).toBeNull();
    expect(storage.getItem('trail_dead_letter_queue')).toBeNull();
  });

  test('keeps IndexedDB queue items that localStorage does not have', async () => {
    await idbSet(CACHE_KEYS.pending, [{ id: 'scan_keep', bib: '2001' }]);
    const storage = memoryStorage({
      trail_pending_sync_queue: JSON.stringify([{ id: 'scan_new', bib: '2002' }]),
    });

    await migrateLocalStorageToIndexedDb(storage);

    await expect(idbGet(CACHE_KEYS.pending)).resolves.toEqual([
      { id: 'scan_keep', bib: '2001' },
      { id: 'scan_new', bib: '2002' },
    ]);
  });

  test('runs only once so a later localStorage write is not copied again', async () => {
    const storage = memoryStorage({
      trail_pending_sync_queue: JSON.stringify([{ id: 'scan_a', bib: '1001' }]),
    });
    await migrateLocalStorageToIndexedDb(storage);

    storage.setItem('trail_pending_sync_queue', JSON.stringify([{ id: 'scan_late', bib: '1009' }]));
    const second = await migrateLocalStorageToIndexedDb(storage);

    expect(second.migrated).toBe(false);
    await expect(idbGet(CACHE_KEYS.pending)).resolves.toEqual([{ id: 'scan_a', bib: '1001' }]);
  });
});
