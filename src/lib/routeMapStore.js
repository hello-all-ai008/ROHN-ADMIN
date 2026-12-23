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
  };
}

async function readCache(eventId, categoryId) {
  const cached = await idbGet(routeMapCacheKey(eventId, categoryId));
  return cached ? normalizeMap(cached, eventId, categoryId) : null;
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
  if (!eventId) return emptyMap(eventId, categoryId);

  try {
    const remote = await fetchRemote(supabase, eventId, categoryId);
    if (remote) {
      const map = normalizeMap(remote, eventId, categoryId);
      await writeCache(map);
      return { map, source: 'remote' };
    }
    if (categoryId) {
      const eventRemote = await fetchRemote(supabase, eventId, null);
      if (eventRemote) {
        const map = normalizeMap({ ...eventRemote, category_id: categoryId }, eventId, categoryId);
        return { map, source: 'remote-event' };
      }
    }
  } catch {
    // Table may not exist yet, or the device is offline.
  }

  const cached = await readCache(eventId, categoryId);
  if (cached) return { map: cached, source: 'cache' };
  if (categoryId) {
    const eventCached = await readCache(eventId, null);
    if (eventCached) {
      return {
        map: normalizeMap({ ...eventCached, category_id: categoryId }, eventId, categoryId),
        source: 'cache-event',
      };
    }
  }
  return { map: emptyMap(eventId, categoryId), source: 'empty' };
}

export async function saveRouteMap({ supabase, map }) {
  const payload = {
    event_id: map.event_id,
    category_id: map.category_id || null,
    route_points: map.route_points || [],
    route_meta: map.route_meta || {},
    cp_pins: map.cp_pins || {},
    updated_at: new Date().toISOString(),
  };
  const cached = normalizeMap({ ...map, ...payload }, map.event_id, map.category_id);
  await writeCache(cached);

  try {
    const existing = await fetchRemote(supabase, payload.event_id, payload.category_id);
    if (existing?.id) {
      const { data, error } = await supabase
        .from('route_maps')
        .update(payload)
        .eq('id', existing.id)
        .select('id, event_id, category_id, route_points, route_meta, cp_pins, updated_at')
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const saved = normalizeMap(data, map.event_id, map.category_id);
        await writeCache(saved);
        return { map: saved, persisted: 'remote' };
      }
    } else {
      const { data, error } = await supabase
        .from('route_maps')
        .insert(payload)
        .select('id, event_id, category_id, route_points, route_meta, cp_pins, updated_at')
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const saved = normalizeMap(data, map.event_id, map.category_id);
        await writeCache(saved);
        return { map: saved, persisted: 'remote' };
      }
    }
  } catch {
    return { map: cached, persisted: 'cache' };
  }

  return { map: cached, persisted: 'cache' };
}
