import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import {
  applyStaffRefreshResult,
  authStorageKeyFromUrl,
  clearCachedStaffProfile,
  readCachedStaffProfile,
  readPersistedAuthSession,
  resolveRestoredSession,
  writeCachedStaffProfile,
} from '../lib/staffAuthCache';

const AuthContext = createContext(null);

// User-facing copy is Thai and non-technical; the underlying error goes to the
// console only. Never surface a Supabase message straight to a marshal's phone.
const MESSAGES = {
  offline: 'ไม่มีสัญญาณอินเทอร์เน็ต — การเข้าสู่ระบบต้องต่อเน็ตก่อน',
  invalidPin: 'รหัส PIN ไม่ถูกต้อง หรือหมดอายุแล้ว กรุณาลองใหม่อีกครั้ง',
  badFormat: 'กรุณากรอกรหัส PIN ให้ครบ (4–12 หลัก)',
  missingSelection: 'กรุณาเลือกงานวิ่งและจุดปฏิบัติงานก่อนกรอกรหัส PIN',
  server: 'ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่ในอีกสักครู่',
};

const MIN_PIN_LENGTH = 4;
const MAX_PIN_LENGTH = 12;

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function authStorageKey() {
  return supabase.storageKey || authStorageKeyFromUrl(import.meta.env?.VITE_SUPABASE_URL);
}

function readLocalSession() {
  return readPersistedAuthSession(browserStorage(), authStorageKey());
}

function readBootAuth() {
  const session = readLocalSession();
  const userId = session?.user?.id || null;
  const staff = userId ? readCachedStaffProfile(userId, browserStorage()) : null;
  return { session, staff, userId };
}

function isBrowserOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function messageForError(error) {
  const code = error?.code || error?.error || '';
  if (code === 'invalid_credentials') return MESSAGES.invalidPin;
  if (code === 'invalid_request') return MESSAGES.badFormat;
  return MESSAGES.server;
}

export function AuthProvider({ children }) {
  const [boot] = useState(readBootAuth);
  const [session, setSession] = useState(boot.session);
  const [staff, setStaff] = useState(boot.staff);
  // A matching local session is enough to leave the splash; getSession() may
  // still be retrying a token refresh in a dead zone.
  const [loading, setLoading] = useState(!boot.session);
  // The user id whose staff row has finished loading — success or failure alike.
  // Deriving the loading flag from it avoids a frame where a freshly signed-in
  // user looks like they have no staff record at all.
  const [staffLoadedFor, setStaffLoadedFor] = useState(boot.session && boot.staff ? boot.userId : null);
  const isMountedRef = useRef(true);
  // Blocks a late getSession()/TOKEN_REFRESHED from putting the previous
  // operator back after the checkpoint UI has already signed out.
  const signedOutRef = useRef(false);
  // Boot, token refresh, and reconnect can all ask for the staff row at once.
  // Run those loads one after another so a later failure cannot hide an earlier
  // successful refresh, and an earlier failure cannot undo a later revoke.
  const staffLoadChainRef = useRef(Promise.resolve());
  // Sign-out bumps this so a previous operator's in-flight staff query cannot
  // mark the next login loaded or write that old profile back.
  const authEpochRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // A user can hold both a global and an event-scoped staff row. Fetch every row
  // in a stable order and resolve the effective one in code, so the role shown in
  // the UI is the same one the database will enforce.
  //
  // The status filter is not optional: private.current_staff_role() ignores any
  // row that is not ACTIVE, so without it a deactivated ADMIN row would still
  // render an admin UI while every admin action was refused by RLS.
  const loadStaffNow = useCallback(async (userId, epoch) => {
    if (epoch !== authEpochRef.current) return;
    if (!userId || signedOutRef.current) {
      setStaff(null);
      return;
    }

    const cached = readCachedStaffProfile(userId, browserStorage());
    if (cached && isMountedRef.current && !signedOutRef.current) {
      setStaff(cached);
      setStaffLoadedFor(userId);
    }

    // Cached profile already unlocked the UI. Skip the doomed request while
    // the radio is down; a later online refresh still revalidates the row.
    if (cached && isBrowserOffline()) return;

    const applyResult = (result) => {
      if (!isMountedRef.current || signedOutRef.current) return;
      if (epoch !== authEpochRef.current) return;
      setStaff(result.staff);
      if (result.persist === 'write') writeCachedStaffProfile(result.staff, browserStorage());
      if (result.persist === 'clear') clearCachedStaffProfile(browserStorage());
    };

    try {
      const { data, error } = await supabase
        .from('staff')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'ACTIVE')
        .order('id', { ascending: true });

      if (error) console.error('Load staff profile failed:', error);
      applyResult(applyStaffRefreshResult({
        userId,
        cached,
        data,
        error,
      }));
    } catch (err) {
      console.error('Load staff profile failed:', err);
      applyResult(applyStaffRefreshResult({
        userId,
        cached,
        error: err,
      }));
    } finally {
      if (isMountedRef.current && epoch === authEpochRef.current && !signedOutRef.current) {
        setStaffLoadedFor(userId);
      }
    }
  }, []);

  const loadStaff = useCallback((userId) => {
    const epoch = authEpochRef.current;
    const run = staffLoadChainRef.current
      .catch(() => {})
      .then(() => loadStaffNow(userId, epoch));
    staffLoadChainRef.current = run;
    return run;
  }, [loadStaffNow]);

  // Restore an existing session, then follow auth state for the rest of the run.
  useEffect(() => {
    let isActive = true;

    const applyRestoredSession = (restoredSession) => {
      if (signedOutRef.current) {
        setSession(null);
        setLoading(false);
        return;
      }
      setSession(resolveRestoredSession({
        restoredSession,
        persistedSession: readLocalSession(),
      }));
      setLoading(false);
    };

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isActive) return;
        applyRestoredSession(data?.session || null);
        const userId = data?.session?.user?.id;
        if (userId && !signedOutRef.current) loadStaff(userId);
      })
      .catch((err) => {
        console.error('Restore session failed:', err);
        if (!isActive) return;
        applyRestoredSession(null);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isActive) return;
      applyRestoredSession(nextSession || null);
      // sessionUserId does not change on TOKEN_REFRESHED, so a staff query that
      // failed while the token was refreshing would otherwise keep the cache.
      if (
        nextSession?.user?.id &&
        !signedOutRef.current &&
        (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')
      ) {
        loadStaff(nextSession.user.id);
      }
    });

    return () => {
      isActive = false;
      listener?.subscription?.unsubscribe();
    };
  }, [loadStaff]);

  const sessionUserId = session?.user?.id || null;
  const staffLoading = Boolean(sessionUserId) && staffLoadedFor !== sessionUserId;

  useEffect(() => {
    if (!sessionUserId) {
      setStaff(null);
      setStaffLoadedFor(null);
      return;
    }
    loadStaff(sessionUserId);
  }, [sessionUserId, loadStaff]);

  // Offline hydrate skips the staff query. Re-check the row when the radio
  // comes back so a deactivation or role change is not stuck until reload.
  useEffect(() => {
    if (!sessionUserId) return undefined;
    const revalidate = () => {
      loadStaff(sessionUserId);
    };
    window.addEventListener('online', revalidate);
    return () => window.removeEventListener('online', revalidate);
  }, [sessionUserId, loadStaff]);

  // eventId is mandatory — it is what lets the server narrow a PIN check to
  // ~1 row instead of scanning every PIN in the database (see staff-login's
  // own header comment). stationId is three-valued and must be passed through
  // verbatim from the slot the operator picked: a uuid string for a specific
  // station, or the literal `null` for the event-wide slot (e.g. ADMIN) — never
  // omit the key once a slot has been chosen.
  const signInWithPin = useCallback(async ({ eventId, stationId, pin, staffName }) => {
    const trimmed = typeof pin === 'string' ? pin.trim() : '';
    if (trimmed.length < MIN_PIN_LENGTH || trimmed.length > MAX_PIN_LENGTH) {
      return { success: false, message: MESSAGES.badFormat };
    }
    if (typeof eventId !== 'string' || !eventId) {
      return { success: false, message: MESSAGES.missingSelection };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { success: false, message: MESSAGES.offline };
    }

    try {
      const { data, error } = await supabase.functions.invoke('staff-login', {
        body: {
          event_id: eventId,
          station_id: stationId ?? null,
          pin: trimmed,
          staffName: staffName || undefined,
        },
      });

      if (error) {
        // Non-2xx responses arrive as FunctionsHttpError; read the JSON body
        // so a wrong PIN is not reported as a server outage.
        let payload = null;
        if (typeof error.context?.json === 'function') {
          payload = await error.context.json().catch(() => null);
        }
        console.error('staff-login invoke failed:', error);
        return { success: false, message: messageForError(payload) };
      }

      if (!data?.token_hash) {
        console.error('staff-login returned no token_hash');
        return { success: false, message: MESSAGES.server };
      }

      const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: data.token_hash,
        type: 'email',
      });

      if (verifyError) {
        console.error('verifyOtp failed:', verifyError);
        return { success: false, message: MESSAGES.server };
      }

      const nextSession = verified?.session || null;
      signedOutRef.current = false;
      setSession(nextSession);

      return {
        success: true,
        assignment: {
          eventId: data.event_id ?? null,
          stationId: data.station_id ?? null,
          role: data.role ?? null,
          label: data.label ?? null,
        },
      };
    } catch (err) {
      console.error('Sign in with PIN failed:', err);
      return { success: false, message: MESSAGES.server };
    }
  }, []);

  const signOut = useCallback(async () => {
    signedOutRef.current = true;
    authEpochRef.current += 1;
    staffLoadChainRef.current = Promise.resolve();
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      return { success: true };
    } catch (err) {
      console.error('Sign out failed:', err);
      return { success: false, message: MESSAGES.server };
    } finally {
      setSession(null);
      setStaff(null);
      setStaffLoadedFor(null);
      clearCachedStaffProfile(browserStorage());
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        staff,
        role: staff?.role || null,
        loading,
        staffLoading,
        signInWithPin,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
