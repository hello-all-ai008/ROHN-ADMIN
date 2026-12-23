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
  let walked = 0;
  let best = null;
  let bestAny = { offset: Infinity, along: 0 };
  for (let i = 1; i < routePoints.length; i += 1) {
    const start = routePoints[i - 1];
    const end = routePoints[i];
    const projected = projectOnSegment(point, start, end);
    const offset = haversineKm(point, projected);
    const segmentKm = haversineKm(start, end);
    const along = walked + segmentKm * projected.t;
    if (offset < bestAny.offset) bestAny = { offset, along };
    if (along + 0.005 >= minAlong) {
      const closer = !best || offset < best.offset - 0.015;
      const similarPlace = best && Math.abs(offset - best.offset) <= 0.015;
      const betterVisit = similarPlace && (preferLater ? along > best.along : along < best.along);
      if (closer || betterVisit) best = { offset, along };
    }
    walked += segmentKm;
  }
  return (best || bestAny).along;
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
