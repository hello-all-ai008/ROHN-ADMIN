import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPinned, RefreshCw, Upload } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { fetchAllRows } from '../lib/supabaseFetch';
import { CACHE_KEYS, idbGet, idbSet } from '../lib/offlineStore';
import { parseGpx, simplifyRoutePoints, matchWaypointsToStations } from '../lib/gpxParser';
import {
  buildCategoryRoute,
  buildEventRoute,
  computeCheckpointProgress,
  isMonitorRunner,
  runnerBelongsToCategory,
} from '../lib/routeProgress';
import { loadRouteMap, saveRouteMap } from '../lib/routeMapStore';
import { computePinDistances, formatKm } from '../lib/routeDistance';
import { useRace } from '../context/RaceContext';
import GpsRouteMap from '../components/route-map/GpsRouteMap';
import RouteSchematic from '../components/route-map/RouteSchematic';
import CpRunnerDrawer from '../components/route-map/CpRunnerDrawer';
import './RouteMapMonitor.css';

export default function RouteMapMonitor() {
  const { addToast } = useRace();
  const addToastRef = useRef(addToast);
  useEffect(() => {
    addToastRef.current = addToast;
  });

  const [events, setEvents] = useState([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [categories, setCategories] = useState([]);
  const [stations, setStations] = useState([]);
  const [checkpoints, setCheckpoints] = useState([]);
  const [runners, setRunners] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [mode, setMode] = useState('schematic');
  const [routeMap, setRouteMap] = useState(null);
  const [loading, setLoading] = useState(false);
  const [mapLoading, setMapLoading] = useState(false);
  const [pinMode, setPinMode] = useState(false);
  const [pinStationId, setPinStationId] = useState('');
  const [selectedStation, setSelectedStation] = useState(null);
  const fileRef = useRef(null);
  const routeMapRef = useRef(null);
  const selectedEventIdRef = useRef(selectedEventId);
  const categoryFilterRef = useRef(categoryFilter);
  const routeRef = useRef([]);
  const mapEditGenRef = useRef(0);
  routeMapRef.current = routeMap;
  selectedEventIdRef.current = selectedEventId;
  categoryFilterRef.current = categoryFilter;

  const selectedCategory = useMemo(
    () => categories.find((cat) => cat.id === categoryFilter) || null,
    [categories, categoryFilter]
  );
  const routeColor = selectedCategory?.color || '#0f172a';

  useEffect(() => {
    async function fetchEvents() {
      try {
        const { data } = await supabase.from('events').select('id, name').order('start_date', { ascending: false });
        if (data?.length) {
          setEvents(data);
          setSelectedEventId(data[0].id);
          await idbSet(CACHE_KEYS.events, data);
          return;
        }
      } catch {
        // Fall through to cache.
      }
      const cached = await idbGet(CACHE_KEYS.events);
      if (Array.isArray(cached) && cached.length > 0) {
        setEvents(cached);
        setSelectedEventId(cached[0].id);
      }
    }
    fetchEvents();
  }, []);

  const fetchData = useCallback(async (silent = false) => {
    if (!selectedEventId) return;
    if (!silent) setLoading(true);
    try {
      const [{ data: stData, error: stError }, { data: catData, error: catError }] = await Promise.all([
        supabase.from('stations').select('*').eq('event_id', selectedEventId).order('sequence_order', { ascending: true }),
        supabase.from('categories').select('*').eq('event_id', selectedEventId).order('distance_km', { ascending: true }),
      ]);
      if (stError) throw stError;
      if (catError) throw catError;

      const loadedCats = catData || [];
      const catIds = loadedCats.map((cat) => cat.id).filter(Boolean);
      let loadedCps = [];
      if (catIds.length > 0) {
        const { data: cpData, error: cpError } = await fetchAllRows((from, to) =>
          supabase
            .from('checkpoint')
            .select('id, category_id, station_id, sequence_order, cutoff_time, stations ( id, name, type, sequence_order )')
            .in('category_id', catIds)
            .order('id', { ascending: true })
            .range(from, to)
        );
        if (cpError) throw cpError;
        loadedCps = cpData || [];
      }

      const { data: runData, error: runError } = await fetchAllRows((from, to) =>
        supabase
          .from('runners')
          .select('*')
          .eq('event_id', selectedEventId)
          .order('id', { ascending: true })
          .range(from, to)
      );
      if (runError) throw runError;

      const cleanRunners = (runData || []).filter(isMonitorRunner);
      setStations(stData || []);
      setCategories(loadedCats);
      setCheckpoints(loadedCps);
      setRunners(cleanRunners);
      await Promise.all([
        idbSet(CACHE_KEYS.stations(selectedEventId), stData || []),
        idbSet(CACHE_KEYS.categories(selectedEventId), loadedCats),
        idbSet(CACHE_KEYS.categoryCheckpoints(selectedEventId), loadedCps),
        idbSet(CACHE_KEYS.runners(selectedEventId), cleanRunners),
      ]);
    } catch (err) {
      const [cachedStations, cachedCats, cachedCps, cachedRunners] = await Promise.all([
        idbGet(CACHE_KEYS.stations(selectedEventId)),
        idbGet(CACHE_KEYS.categories(selectedEventId)),
        idbGet(CACHE_KEYS.categoryCheckpoints(selectedEventId)),
        idbGet(CACHE_KEYS.runners(selectedEventId)),
      ]);
      setStations(Array.isArray(cachedStations) ? cachedStations : []);
      setCategories(Array.isArray(cachedCats) ? cachedCats : []);
      setCheckpoints(Array.isArray(cachedCps) ? cachedCps : []);
      setRunners(Array.isArray(cachedRunners) ? cachedRunners.filter(isMonitorRunner) : []);
      if (!silent) {
        addToastRef.current?.(
          Array.isArray(cachedRunners) ? 'โหลดจากแคชในเครื่อง (ออฟไลน์)' : `ดึงข้อมูลไม่สำเร็จ: ${err.message}`,
          !Array.isArray(cachedRunners)
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!selectedEventId) return undefined;
    let debounceTimer = null;
    const scheduleRefetch = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fetchData(true), 400);
    };
    const channel = supabase
      .channel(`runners-live-route-map-${selectedEventId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'runners', filter: `event_id=eq.${selectedEventId}` }, scheduleRefetch)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'runners', filter: `event_id=eq.${selectedEventId}` }, scheduleRefetch)
      .subscribe();
    return () => {
      clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [selectedEventId, fetchData]);

  useEffect(() => {
    let cancelled = false;
    async function loadMap() {
      if (!selectedEventId) return;
      const categoryId = categoryFilter === 'ALL' ? null : categoryFilter;
      const gen = ++mapEditGenRef.current;
      setMapLoading(true);
      routeMapRef.current = null;
      setRouteMap(null);
      try {
        const { map, source, flushMap } = await loadRouteMap({ supabase, eventId: selectedEventId, categoryId });
        if (cancelled || gen !== mapEditGenRef.current) return;
        routeMapRef.current = map;
        setRouteMap(map);
        setMode(map.route_points?.length ? 'gps' : 'schematic');
        setSelectedStation(null);
        if (source === 'cache-dirty' || source === 'cache-event-dirty') {
          saveRouteMap({ supabase, map: flushMap || map }).then(({ map: saved }) => {
            if (cancelled || gen !== mapEditGenRef.current) return;
            if (source === 'cache-event-dirty') return;
            routeMapRef.current = saved;
            setRouteMap(saved);
          }).catch(() => {});
        }
      } catch (err) {
        if (!cancelled && gen === mapEditGenRef.current) {
          addToastRef.current?.(`โหลดแผนที่ไม่สำเร็จ: ${err.message}`, true);
        }
      } finally {
        if (!cancelled && gen === mapEditGenRef.current) setMapLoading(false);
      }
    }
    loadMap();
    return () => { cancelled = true; };
  }, [selectedEventId, categoryFilter]);

  const scopedRunners = useMemo(() => {
    if (!selectedCategory) return runners;
    return runners.filter((runner) => runnerBelongsToCategory(runner, selectedCategory));
  }, [runners, selectedCategory]);

  const route = useMemo(() => {
    if (selectedCategory) {
      const catRoute = buildCategoryRoute(selectedCategory.id, checkpoints, stations);
      return catRoute.length > 0 ? catRoute : buildEventRoute(stations);
    }
    return buildEventRoute(stations);
  }, [selectedCategory, checkpoints, stations]);
  routeRef.current = route;

  const progress = useMemo(() => {
    const routeForRunner = selectedCategory
      ? null
      : (runner) => {
          const cat = categories.find((item) => runnerBelongsToCategory(runner, item));
          if (!cat) return route;
          const catRoute = buildCategoryRoute(cat.id, checkpoints, stations);
          return catRoute.length > 0 ? catRoute : route;
        };
    return computeCheckpointProgress(scopedRunners, route, routeForRunner);
  }, [scopedRunners, route, selectedCategory, categories, checkpoints, stations]);

  const progressByStation = useMemo(() => {
    const map = {};
    progress.nodes.forEach((node) => {
      map[node.station.id] = { passed: node.passed.length, inSegment: node.inSegment.length };
    });
    return map;
  }, [progress]);

  const persistMap = useCallback(async (next, { quiet = false } = {}) => {
    const gen = ++mapEditGenRef.current;
    routeMapRef.current = next;
    setRouteMap(next);
    const { map, persisted } = await saveRouteMap({ supabase, map: next });
    if (gen === mapEditGenRef.current) {
      routeMapRef.current = map;
      setRouteMap(map);
    } else if (map?.id && routeMapRef.current && !routeMapRef.current.id) {
      routeMapRef.current = { ...routeMapRef.current, id: map.id };
    }
    if (!quiet && persisted === 'cache') {
      addToastRef.current?.('บันทึกแผนที่ไว้ในเครื่องแล้ว (ยังซิงก์เซิร์ฟเวอร์ไม่ได้)', false);
    }
  }, []);

  const handleGpxUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedEventId || mapLoading) return;
    const eventId = selectedEventId;
    const filter = categoryFilter;
    try {
      const xml = await file.text();
      if (selectedEventIdRef.current !== eventId || categoryFilterRef.current !== filter) {
        addToastRef.current?.('ยกเลิกการนำเข้า GPX เพราะงานวิ่งหรือระยะถูกเปลี่ยนระหว่างอ่านไฟล์', true);
        return;
      }
      const parsed = parseGpx(xml);
      if (parsed.points.length === 0 && parsed.waypoints.length === 0) {
        addToastRef.current?.('ไฟล์ GPX ไม่มีพิกัดเส้นทางหรือจุด waypoint', true);
        return;
      }
      const categoryId = filter === 'ALL' ? null : filter;
      const currentMap = routeMapRef.current || {};
      const snapped = matchWaypointsToStations(parsed.waypoints, routeRef.current);
      const nextPoints = parsed.points.length > 0
        ? simplifyRoutePoints(parsed.points)
        : (currentMap.route_points || []);
      const next = {
        ...currentMap,
        event_id: eventId,
        category_id: categoryId,
        route_points: nextPoints,
        route_meta: {
          ...(currentMap.route_meta || {}),
          fileName: file.name,
          distanceKm: parsed.points.length > 0
            ? Number(parsed.distanceKm.toFixed(2))
            : (currentMap.route_meta?.distanceKm ?? 0),
          pointCount: parsed.points.length > 0
            ? parsed.points.length
            : (currentMap.route_meta?.pointCount || nextPoints.length),
          source: parsed.source || currentMap.route_meta?.source || null,
          waypointCount: parsed.waypoints.length,
          waypoints: parsed.waypoints,
        },
        cp_pins: { ...(currentMap.cp_pins || {}), ...snapped },
      };
      await persistMap(next);
      setMode('gps');
      addToastRef.current?.(
        `นำเข้า GPX แล้ว · ${parsed.points.length} จุด · ${parsed.distanceKm.toFixed(2)} กม.`,
        false
      );
    } catch (err) {
      addToastRef.current?.(`อ่านไฟล์ GPX ไม่สำเร็จ: ${err.message}`, true);
    }
  };

  const handlePin = async (stationId, coord) => {
    const currentMap = routeMapRef.current;
    const expectedCategoryId = categoryFilter === 'ALL' ? null : categoryFilter;
    if (!currentMap || !selectedEventId || mapLoading) return;
    if (currentMap.event_id !== selectedEventId || (currentMap.category_id || null) !== expectedCategoryId) return;
    const next = {
      ...currentMap,
      event_id: selectedEventId,
      category_id: expectedCategoryId,
      cp_pins: { ...(currentMap.cp_pins || {}), [stationId]: coord },
    };
    routeMapRef.current = next;
    await persistMap(next, { quiet: true });
  };

  const handleSnapWaypoints = async () => {
    const currentMap = routeMapRef.current;
    const expectedCategoryId = categoryFilter === 'ALL' ? null : categoryFilter;
    if (!currentMap || mapLoading) return;
    if (currentMap.event_id !== selectedEventId || (currentMap.category_id || null) !== expectedCategoryId) return;
    const waypoints = currentMap?.route_meta?.waypoints || [];
    const snapped = matchWaypointsToStations(waypoints, route);
    if (Object.keys(snapped).length === 0) {
      addToastRef.current?.('ไม่พบ waypoint ที่ชื่อตรงกับสถานี', true);
      return;
    }
    await persistMap({
      ...currentMap,
      event_id: selectedEventId,
      category_id: expectedCategoryId,
      cp_pins: { ...(currentMap?.cp_pins || {}), ...snapped },
    });
    addToastRef.current?.(`ปักหมุดจาก waypoint แล้ว ${Object.keys(snapped).length} จุด`, false);
  };

  const selectedProgress = progress.nodes.find((node) => node.station.id === selectedStation?.id);
  const distanceLabel = selectedCategory
    ? `${selectedCategory.name} · ${selectedCategory.distance_km} ${selectedCategory.unit || 'km'}`
    : 'ทุกระยะ';
  const gpxSummary = routeMap?.route_meta?.distanceKm != null
    ? `เส้นทาง ${routeMap.route_meta.distanceKm} กม. · ${routeMap.route_meta.pointCount || routeMap.route_points.length} จุด`
    : (routeMap?.route_points?.length ? `เส้นทาง ${routeMap.route_points.length} จุด` : 'ยังไม่ได้อัปโหลด GPX');
  const pinDistances = useMemo(
    () => computePinDistances(route, routeMap?.cp_pins || {}, routeMap?.route_points || []),
    [route, routeMap]
  );

  return (
    <div className="page active rm-page">
      <div className="page-head" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1>แผนที่เส้นทาง</h1>
          <p>ติดตามจำนวนนักวิ่งที่ผ่านแต่ละจุด และตำแหน่งล่าสุดบนเส้นทาง</p>
        </div>
        <div className="rm-toolbar">
          <select
            className="search"
            value={selectedEventId}
            onChange={(e) => {
              setSelectedEventId(e.target.value);
              setCategoryFilter('ALL');
              setSelectedStation(null);
              setPinStationId('');
            }}
          >
            {events.length === 0 && <option value="">ไม่มีงานวิ่ง</option>}
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
          </select>
          <button className="btn btn-sm" type="button" onClick={() => fetchData()} disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#fff', color: 'var(--ink)', border: '1px solid var(--line)' }}>
            <RefreshCw size={14} /> รีเฟรช
          </button>
        </div>
      </div>

      <div className="rm-cats">
        <button type="button" className="rm-cat" onClick={() => setCategoryFilter('ALL')} style={{ borderColor: categoryFilter === 'ALL' ? 'var(--ink)' : 'var(--line)', background: categoryFilter === 'ALL' ? 'var(--ink)' : 'var(--bg-soft)', color: categoryFilter === 'ALL' ? '#fff' : 'var(--ink-2)' }}>
          ทั้งหมด
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className="rm-cat"
            onClick={() => setCategoryFilter(cat.id)}
            style={{
              borderColor: cat.color || '#3b82f6',
              background: categoryFilter === cat.id ? (cat.color || '#3b82f6') : 'var(--bg-soft)',
              color: categoryFilter === cat.id ? '#fff' : (cat.color || '#3b82f6'),
            }}
          >
            {cat.name} ({cat.distance_km} {cat.unit || 'km'})
          </button>
        ))}
      </div>

      <div className="rm-toolbar">
        <div className="rm-mode">
          <button type="button" className={mode === 'gps' ? 'active' : ''} onClick={() => setMode('gps')}>แผนที่ GPS</button>
          <button type="button" className={mode === 'schematic' ? 'active' : ''} onClick={() => setMode('schematic')}>แผนผังจุดตรวจ</button>
        </div>
        <span className="rm-summary">{gpxSummary}</span>
      </div>

      {loading ? (
        <div className="empty">กำลังโหลดข้อมูล...</div>
      ) : (
        <div className={`rm-layout ${selectedStation ? '' : 'no-drawer'}`}>
          <div className="rm-stage">
            {mode === 'gps' ? (
              <>
                {mapLoading ? (
                  <div className="empty">กำลังโหลดแผนที่...</div>
                ) : (
                <>
                <div className="rm-setup">
                  <label className="btn btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <Upload size={14} /> อัปโหลด GPX
                    <input ref={fileRef} type="file" accept=".gpx,application/gpx+xml,text/xml" hidden onChange={handleGpxUpload} />
                  </label>
                  <button type="button" className={`btn btn-sm ${pinMode ? '' : ''}`} onClick={() => setPinMode((v) => !v)} style={{ background: pinMode ? 'var(--ink)' : '#fff', color: pinMode ? '#fff' : 'var(--ink)', border: '1px solid var(--line)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <MapPinned size={14} /> {pinMode ? 'กำลังปักหมุด' : 'โหมดปักหมุด CP'}
                  </button>
                  {pinMode && (
                    <select className="search" value={pinStationId} onChange={(e) => setPinStationId(e.target.value)}>
                      <option value="">เลือกจุด Start / CP / Finish</option>
                      {route.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                    </select>
                  )}
                  {(routeMap?.route_meta?.waypoints || []).length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ background: '#fff', color: 'var(--ink)', border: '1px solid var(--line)' }}
                      onClick={handleSnapWaypoints}
                    >
                      ปักจาก waypoint GPX
                    </button>
                  )}
                  {pinDistances.rows.length > 0 && (
                    <div className="rm-pin-list">
                      <span className="rm-summary">
                        {pinDistances.label} · รวม {formatKm(pinDistances.totalKm)} กม.
                      </span>
                      {pinDistances.rows.map((row) => (
                        <span key={row.station.id} className="rm-pin-chip">
                          {row.station.name}: กม. {formatKm(row.cumulativeKm)}
                          {row.segmentKm > 0 ? ` · +${formatKm(row.segmentKm)} กม.` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <GpsRouteMap
                  points={routeMap?.route_points || []}
                  stations={route}
                  pins={routeMap?.cp_pins || {}}
                  progressByStation={progressByStation}
                  pinDistances={pinDistances}
                  routeColor={routeColor}
                  pinMode={pinMode}
                  selectedStationId={pinStationId}
                  onPin={handlePin}
                  onSelectStation={setSelectedStation}
                />
                </>
                )}
              </>
            ) : (
              <RouteSchematic
                route={route}
                progress={progress}
                routeColor={routeColor}
                distanceLabel={distanceLabel}
                onSelectStation={setSelectedStation}
              />
            )}
          </div>

          {selectedStation && selectedProgress && (
            <CpRunnerDrawer
              station={selectedStation}
              passed={selectedProgress.passed}
              inSegment={selectedProgress.inSegment}
              categories={categories}
              onClose={() => setSelectedStation(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
