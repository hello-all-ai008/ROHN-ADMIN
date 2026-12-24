import { describe, expect, test } from 'vitest';
import {
  applyStaffRefreshResult,
  authStorageKeyFromUrl,
  readCachedStaffProfile,
  readPersistedAuthSession,
  resolveRestoredSession,
} from './staffAuthCache';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

const USER_ID = 'user-marshal-1';
const OTHER_USER_ID = 'user-other-2';
const STAFF_KEY = 'trail_cached_staff_profile';
const AUTH_KEY = 'sb-kjtbfzsgnsvkfjgayuys-auth-token';

const marshalProfile = {
  id: 'staff-1',
  user_id: USER_ID,
  role: 'MARSHAL',
  status: 'ACTIVE',
  name: 'สมชาย',
};

const persistedSession = {
  access_token: 'access',
  refresh_token: 'refresh',
  expires_at: 1_700_000_000,
  user: { id: USER_ID, email: 'marshal@example.com' },
};

describe('offline reload hydration', () => {
  test('reads the cached staff profile immediately for the signed-in user', () => {
    const storage = memoryStorage({
      [STAFF_KEY]: JSON.stringify(marshalProfile),
    });

    expect(readCachedStaffProfile(USER_ID, storage)).toEqual(marshalProfile);
  });

  test('rejects a cached staff profile that belongs to a different user', () => {
    const storage = memoryStorage({
      [STAFF_KEY]: JSON.stringify(marshalProfile),
    });

    expect(readCachedStaffProfile(OTHER_USER_ID, storage)).toBeNull();
  });

  test('hydrates a persisted local session without a network round-trip', () => {
    const storage = memoryStorage({
      [AUTH_KEY]: JSON.stringify(persistedSession),
    });

    expect(readPersistedAuthSession(storage, AUTH_KEY)).toEqual(persistedSession);
    expect(authStorageKeyFromUrl('https://kjtbfzsgnsvkfjgayuys.supabase.co')).toBe(AUTH_KEY);
  });

  test('does not invent a session when local storage has none', () => {
    expect(readPersistedAuthSession(memoryStorage(), AUTH_KEY)).toBeNull();
    expect(resolveRestoredSession({
      restoredSession: null,
      persistedSession: null,
    })).toBeNull();
  });

  test('keeps the persisted session when restore cannot reach the server', () => {
    expect(resolveRestoredSession({
      restoredSession: null,
      persistedSession,
    })).toEqual(persistedSession);
  });

  test('keeps the cached profile when a background refresh fails on the network', () => {
    expect(applyStaffRefreshResult({
      userId: USER_ID,
      cached: marshalProfile,
      error: { message: 'Failed to fetch' },
    })).toEqual({ staff: marshalProfile, persist: 'keep' });
  });

  test('updates the staff profile when the online background refresh succeeds', () => {
    const refreshed = { ...marshalProfile, name: 'สมชาย อัปเดต' };

    expect(applyStaffRefreshResult({
      userId: USER_ID,
      cached: marshalProfile,
      data: [refreshed],
    })).toEqual({ staff: refreshed, persist: 'write' });
  });

  test('revokes access when the server returns no ACTIVE staff row', () => {
    expect(applyStaffRefreshResult({
      userId: USER_ID,
      cached: marshalProfile,
      data: [],
    })).toEqual({ staff: null, persist: 'clear' });
  });

  test('keeps the cached profile when an online refresh gets an auth-looking error', () => {
    // A failed token refresh can send the staff query as anon; staff denies
    // anon, which looks like unauthorized even though the local session remains.
    expect(applyStaffRefreshResult({
      userId: USER_ID,
      cached: marshalProfile,
      error: { status: 401, code: '42501', message: 'permission denied for table staff' },
    })).toEqual({ staff: marshalProfile, persist: 'keep' });
  });

  test('does not revoke a cached profile on an auth error while offline', () => {
    expect(applyStaffRefreshResult({
      userId: USER_ID,
      cached: marshalProfile,
      error: { status: 401, code: 'PGRST301', message: 'JWT expired' },
    })).toEqual({ staff: marshalProfile, persist: 'keep' });
  });
});
