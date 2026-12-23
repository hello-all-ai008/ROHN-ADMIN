import { CACHE_KEYS, idbGet, idbSet } from './offlineStore';

export function routeMapCacheKey(eventId, categoryId) {
  return CACHE_KEYS.routeMap(eventId, categoryId);
}

function emptyMap(eventId, categoryId) {
  return {
    event_id: eventId,
    category_id: categoryId || null,
    route_points: [],
    route_meta: {},
    cp_pins: {},
    dirty: false,
  };
}

function normalizeMap(row, eventId, categoryId) {
  if (!row) return emptyMap(eventId, categoryId);
  return {
    id: row.id || null,
    event_id: row.event_id || eventId,
    category_id: row.category_id ?? categoryId ?? null,
    route_points: Array.isArray(row.route_points) ? row.route_points : [],
    route_meta: row.route_meta && typeof row.route_meta === 'object' ? row.route_meta : {},
    cp_pins: row.cp_pins && typeof row.cp_pins === 'object' ? row.cp_pins : {},
    updated_at: row.updated_at || null,
    dirty: Boolean(row.dirty),
  };
}

async function readCache(eventId, categoryId) {
  try {
    const cached = await idbGet(routeMapCacheKey(eventId, categoryId));
    return { ok: true, map: cached ? normalizeMap(cached, eventId, categoryId) : null };
  } catch {
    return { ok: false, map: null };
  }
}

async function writeCache(map) {
  await idbSet(routeMapCacheKey(map.event_id, map.category_id), map);
}

async function fetchRemote(supabase, eventId, categoryId) {
  let query = supabase
    .from('route_maps')
    .select('id, event_id, category_id, route_points, route_meta, cp_pins, updated_at')
    .eq('event_id', eventId);
  query = categoryId ? query.eq('category_id', categoryId) : query.is('category_id', null);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

export async function loadRouteMap({ supabase, eventId, categoryId }) {
  if (!eventId) return { map: emptyMap(eventId, categoryId), source: 'empty' };

  const cachedRead = await readCache(eventId, categoryId);
  const cached = cachedRead.map;

  try {
    const remote = await fetchRemote(supabase, eventId, categoryId);
    if (cached?.dirty) {
      return { map: cached, source: 'cache-dirty' };
    }
    if (remote) {
      const map = normalizeMap(remote, eventId, categoryId);
      if (cachedRead.ok) await writeCache(map);
      return { map, source: 'remote' };
    }
    if (categoryId) {
      const eventCachedRead = await readCache(eventId, null);
      const eventCached = eventCachedRead.map;
      if (eventCached?.dirty) {
        return {
          map: normalizeMap({ ...eventCached, category_id: categoryId }, eventId, categoryId),
          source: 'cache-event-dirty',
          flushMap: eventCached,
        };
      }
      const eventRemote = await fetchRemote(supabase, eventId, null);
      if (eventRemote) {
        const map = normalizeMap({ ...eventRemote, category_id: categoryId, dirty: false }, eventId, categoryId);
        return { map, source: 'remote-event' };
      }
    }
  } catch {
    // Table may not exist yet, or the device is offline.
  }

  if (cached) return { map: cached, source: 'cache' };
  if (categoryId) {
    const eventCached = (await readCache(eventId, null)).map;
    if (eventCached) {
      return {
        map: normalizeMap({ ...eventCached, category_id: categoryId }, eventId, categoryId),
        source: 'cache-event',
      };
    }
  }
  return { map: emptyMap(eventId, categoryId), source: 'empty' };
}

let saveChain = Promise.resolve();

async function writeRemote(supabase, payload) {
  const existing = await fetchRemote(supabase, payload.event_id, payload.category_id);
  if (existing?.id) {
    const { data, error } = await supabase
      .from('route_maps')
      .update(payload)
      .eq('id', existing.id)
      .select('id, event_id, category_id, route_points, route_meta, cp_pins, updated_at')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  const inserted = await supabase
    .from('route_maps')
    .insert(payload)
    .select('id, event_id, category_id, route_points, route_meta, cp_pins, updated_at')
    .maybeSingle();
  if (!inserted.error) return inserted.data;

  const raced = await fetchRemote(supabase, payload.event_id, payload.category_id);
  if (!raced?.id) throw inserted.error;
  const { data, error } = await supabase
    .from('route_maps')
    .update(payload)
    .eq('id', raced.id)
    .select('id, event_id, category_id, route_points, route_meta, cp_pins, updated_at')
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function saveRouteMapNow({ supabase, map }) {
  const payload = {
    event_id: map.event_id,
    category_id: map.category_id || null,
    route_points: map.route_points || [],
    route_meta: map.route_meta || {},
    cp_pins: map.cp_pins || {},
    updated_at: new Date().toISOString(),
  };
  const cached = normalizeMap({ ...map, ...payload, dirty: true }, map.event_id, map.category_id);
  await writeCache(cached);

  try {
    const data = await writeRemote(supabase, payload);
    if (data) {
      const saved = normalizeMap({ ...data, dirty: false }, map.event_id, map.category_id);
      await writeCache(saved);
      return { map: saved, persisted: 'remote' };
    }
  } catch {
    return { map: cached, persisted: 'cache' };
  }

  return { map: cached, persisted: 'cache' };
}

export function saveRouteMap(args) {
  const run = saveChain.then(() => saveRouteMapNow(args), () => saveRouteMapNow(args));
  saveChain = run.then(() => undefined, () => undefined);
  return run;
}
