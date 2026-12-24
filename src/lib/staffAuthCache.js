import { pickPrimaryStaffRow } from './roles';

export const STAFF_PROFILE_CACHE_KEY = 'trail_cached_staff_profile';

function parseJson(raw) {
  if (raw == null || raw === '') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isUsableSession(session) {
  return Boolean(
    session &&
    typeof session === 'object' &&
    session.access_token &&
    session.refresh_token &&
    session.user?.id
  );
}

export function authStorageKeyFromUrl(supabaseUrl) {
  try {
    const host = new URL(supabaseUrl).hostname;
    const projectRef = host.split('.')[0];
    return projectRef ? `sb-${projectRef}-auth-token` : null;
  } catch {
    return null;
  }
}

export function readPersistedAuthSession(storage, storageKey) {
  if (!storage || !storageKey) return null;
  const parsed = parseJson(storage.getItem(storageKey));
  const session = parsed?.currentSession && typeof parsed.currentSession === 'object'
    ? parsed.currentSession
    : parsed;
  return isUsableSession(session) ? session : null;
}

export function readCachedStaffProfile(userId, storage = globalThis.localStorage) {
  if (!userId || !storage) return null;
  const cached = parseJson(storage.getItem(STAFF_PROFILE_CACHE_KEY));
  return cached?.user_id === userId ? cached : null;
}

export function writeCachedStaffProfile(profile, storage = globalThis.localStorage) {
  if (!storage || !profile) return;
  storage.setItem(STAFF_PROFILE_CACHE_KEY, JSON.stringify(profile));
}

export function clearCachedStaffProfile(storage = globalThis.localStorage) {
  storage?.removeItem(STAFF_PROFILE_CACHE_KEY);
}

// Prefer the session Supabase just restored. If that came back empty but the
// persisted local session is still on disk, the restore failed to reach the
// server — keep the local session so an offline reload is not treated as logout.
export function resolveRestoredSession({ restoredSession, persistedSession }) {
  if (isUsableSession(restoredSession)) return restoredSession;
  if (isUsableSession(persistedSession)) return persistedSession;
  return null;
}

export function applyStaffRefreshResult({ userId, cached, data, error }) {
  const cachedForUser = cached?.user_id === userId ? cached : null;

  // Query errors are not a staff revoke. A failed token refresh can send the
  // request as anon, and `staff` denies anon with a permission error even
  // though the local session is still the one we hydrated from.
  if (error) return { staff: cachedForUser, persist: 'keep' };

  const primary = pickPrimaryStaffRow(data);
  if (primary) return { staff: primary, persist: 'write' };
  return { staff: null, persist: 'clear' };
}
