const EARTH_RADIUS_KM = 6371;

export function haversineKm(a, b) {
  if (!a || !b) return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function projectOnSegment(point, start, end) {
  const dx = end.lng - start.lng;
  const dy = end.lat - start.lat;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0
    ? 0
    : Math.max(0, Math.min(1, ((point.lng - start.lng) * dx + (point.lat - start.lat) * dy) / len2));
  return {
    lat: start.lat + t * dy,
    lng: start.lng + t * dx,
    t,
  };
}

export function distanceAlongRouteKm(point, routePoints, minAlongKm = 0, preferLater = false) {
  if (!point || !Array.isArray(routePoints) || routePoints.length === 0) return null;
  if (routePoints.length === 1) return haversineKm(point, routePoints[0]);

  const minAlong = Number.isFinite(minAlongKm) ? minAlongKm : 0;
  const candidates = [];
  let walked = 0;
  for (let i = 1; i < routePoints.length; i += 1) {
    const start = routePoints[i - 1];
    const end = routePoints[i];
    const projected = projectOnSegment(point, start, end);
    const segmentKm = haversineKm(start, end);
    candidates.push({
      offset: haversineKm(point, projected),
      along: walked + segmentKm * projected.t,
    });
    walked += segmentKm;
  }

  const visits = [];
  candidates.forEach((candidate, index) => {
    const prev = candidates[index - 1];
    const next = candidates[index + 1];
    if (prev && candidate.offset > prev.offset) return;
    if (next && candidate.offset > next.offset) return;
    const last = visits[visits.length - 1];
    if (last && candidate.along - last.along <= 0.03) {
      if (candidate.offset < last.offset) visits[visits.length - 1] = candidate;
      return;
    }
    visits.push(candidate);
  });

  const eligible = visits.filter((visit) => visit.along + 0.005 >= minAlong);
  const pool = eligible.length > 0 ? eligible : visits;
  let minOffset = Infinity;
  pool.forEach((visit) => {
    if (visit.offset < minOffset) minOffset = visit.offset;
  });
  const samePlace = pool.filter((visit) => visit.offset <= minOffset + 0.03);
  return (preferLater ? samePlace[samePlace.length - 1] : samePlace[0]).along;
}

function pinnedStations(stations, pins) {
  return [...(stations || [])]
    .filter((station) => {
      const pin = pins?.[station.id];
      return pin && Number.isFinite(pin.lat) && Number.isFinite(pin.lng);
    })
    .sort((a, b) => (a.sequence_order || 0) - (b.sequence_order || 0));
}

export function computePinDistances(stations, pins, routePoints) {
  const pinned = pinnedStations(stations, pins);
  const useGpx = Array.isArray(routePoints) && routePoints.length >= 2;
  const rows = [];
  let previousAlong = null;

  pinned.forEach((station, index) => {
    const pin = pins[station.id];
    let cumulativeKm = 0;
    let segmentKm = 0;
    if (useGpx) {
      cumulativeKm = distanceAlongRouteKm(pin, routePoints, previousAlong || 0, previousAlong != null) || 0;
      segmentKm = previousAlong == null ? 0 : Math.max(0, cumulativeKm - previousAlong);
      previousAlong = cumulativeKm;
    } else if (index > 0) {
      segmentKm = haversineKm(pins[pinned[index - 1].id], pin);
      cumulativeKm = rows[index - 1].cumulativeKm + segmentKm;
    }
    rows.push({
      station,
      pin,
      cumulativeKm,
      segmentKm,
      previousStation: index > 0 ? pinned[index - 1] : null,
    });
  });

  return {
    mode: useGpx ? 'gpx' : 'straight',
    label: useGpx ? 'ตามเส้น GPX' : 'ระยะทางตรง',
    rows,
    totalKm: rows.length ? rows[rows.length - 1].cumulativeKm : 0,
  };
}

export function formatKm(value) {
  const km = Number(value);
  if (!Number.isFinite(km)) return '—';
  return km.toFixed(1);
}
