const EARTH_RADIUS_KM = 6371;

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'));
  return match ? match[1] : null;
}

function innerName(block) {
  const match = String(block || '').match(/<name\b[^>]*>([\s\S]*?)<\/name>/i);
  if (!match) return '';
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
}

function parseCoord(latRaw, lonRaw) {
  const lat = Number(latRaw);
  const lng = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function collectPoints(xml, tagName) {
  const points = [];
  const re = new RegExp(`<${tagName}\\b([^>]*)(?:/>|>([\\s\\S]*?)</${tagName}>)`, 'gi');
  let match;
  while ((match = re.exec(xml))) {
    const coord = parseCoord(attr(match[1], 'lat'), attr(match[1], 'lon'));
    if (!coord) continue;
    const point = { ...coord };
    if (tagName === 'wpt') point.name = innerName(match[2]);
    points.push(point);
  }
  return points;
}

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function routeDistanceKm(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineKm(points[i - 1], points[i]);
  }
  return total;
}

export function simplifyRoutePoints(points, maxPoints = 800) {
  if (!Array.isArray(points) || points.length <= maxPoints) return points || [];
  const last = points.length - 1;
  const step = last / (maxPoints - 1);
  const simplified = [];
  for (let i = 0; i < maxPoints - 1; i += 1) {
    simplified.push(points[Math.round(i * step)]);
  }
  simplified.push(points[last]);
  return simplified;
}

/**
 * Parse a GPX document into track/route points and named waypoints.
 * Track points win for the polyline; route points are the fallback.
 * @param {string} xml
 */
export function parseGpx(xml) {
  const text = String(xml || '');
  if (!text.trim()) {
    return { points: [], waypoints: [], distanceKm: 0, source: null };
  }

  const trackPoints = collectPoints(text, 'trkpt');
  const routePoints = collectPoints(text, 'rtept');
  const waypoints = collectPoints(text, 'wpt');
  const points = trackPoints.length > 0 ? trackPoints : routePoints;
  const source = trackPoints.length > 0 ? 'trkpt' : (routePoints.length > 0 ? 'rtept' : null);

  return {
    points,
    waypoints,
    distanceKm: routeDistanceKm(points),
    source,
  };
}

export function matchWaypointsToStations(waypoints, stations) {
  const pins = {};
  (waypoints || []).forEach((wpt) => {
    const name = String(wpt.name || '').trim().toLowerCase();
    if (!name) return;
    const station = (stations || []).find((st) => String(st.name || '').trim().toLowerCase() === name);
    if (station?.id) pins[station.id] = { lat: wpt.lat, lng: wpt.lng };
  });
  return pins;
}
