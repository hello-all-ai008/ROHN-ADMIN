export function isMonitorRunner(runner) {
  const bib = String(runner?.bib || '');
  return bib !== 'RUNNER_CONFIG' && !bib.startsWith('__');
}

function normalizeLabel(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizeUnit(value) {
  const unit = normalizeLabel(value);
  if (!unit) return '';
  if (unit === 'k' || unit === 'km' || unit === 'kms' || unit === 'kilometer' || unit === 'kilometers') return 'km';
  if (unit === 'mi' || unit === 'mile' || unit === 'miles') return 'mi';
  return unit;
}

function runnerDistance(runner) {
  if (runner?.distance != null && runner.distance !== '') {
    const value = Number(runner.distance);
    if (Number.isFinite(value)) {
      return { value, unit: normalizeUnit(runner.unit) };
    }
  }
  const match = String(runner?.cat || '').match(/^([\d.]+)\s*([a-zA-Z]+)/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  return { value, unit: normalizeUnit(match[2]) };
}

export function runnerBelongsToCategory(runner, category) {
  if (!category) return true;
  if (runner.category_id) return runner.category_id === category.id;

  const catName = normalizeLabel(category.name);
  const labels = [runner.cat_name, runner.cat].map(normalizeLabel).filter(Boolean);
  const runnerDist = runnerDistance(runner);
  const categoryDist = category.distance_km != null ? Number(category.distance_km) : null;
  const categoryUnit = normalizeUnit(category.unit || 'km');
  if (runnerDist && categoryDist != null) {
    if (runnerDist.value !== categoryDist) return false;
    if (runnerDist.unit && categoryUnit && runnerDist.unit !== categoryUnit) return false;
  }

  if (categoryDist != null && catName) {
    const formatted = [
      `${category.distance_km} ${categoryUnit} : ${catName}`,
      `${category.distance_km}${categoryUnit} : ${catName}`,
      `${category.distance_km} ${normalizeLabel(category.unit || 'km')} : ${catName}`,
    ];
    if (labels.some((label) => formatted.includes(label))) return true;
  }

  return Boolean(catName) && labels.includes(catName);
}

function stationFromCheckpoint(cp, stationsById) {
  const nested = Array.isArray(cp.stations) ? cp.stations[0] : cp.stations;
  const fromList = stationsById.get(cp.station_id) || {};
  return {
    id: cp.station_id || nested?.id || fromList.id,
    name: nested?.name || fromList.name || `จุดที่ ${cp.sequence_order}`,
    type: nested?.type || fromList.type || 'CP',
    sequence_order: cp.sequence_order,
    cutoff_time: cp.cutoff_time || null,
  };
}

export function buildCategoryRoute(categoryId, categoryCheckpoints, stations) {
  const stationsById = new Map((stations || []).map((st) => [st.id, st]));
  return (categoryCheckpoints || [])
    .filter((cp) => cp.category_id === categoryId)
    .sort((a, b) => (a.sequence_order || 0) - (b.sequence_order || 0))
    .map((cp) => stationFromCheckpoint(cp, stationsById))
    .filter((st) => st.id);
}

export function buildEventRoute(stations) {
  return [...(stations || [])]
    .sort((a, b) => (a.sequence_order || 0) - (b.sequence_order || 0))
    .map((st) => ({
      id: st.id,
      name: st.name,
      type: st.type || 'CP',
      sequence_order: st.sequence_order,
      cutoff_time: null,
    }));
}

function checkedInTime(runner) {
  if (runner.checkin) return runner.checkin;
  if (runner.checked_in_at) return runner.checked_in_at;
  if (runner.registration_status === 'CHECKED_IN') return runner.checked_in_at || 'checked-in';
  return null;
}

export function passTimeAt(runner, station) {
  if (!runner || !station) return null;
  if (station.type === 'FINISH') {
    const finish = runner.finish ?? runner.cps?.[station.id] ?? runner.cps?.[station.name];
    return finish == null || finish === '' ? null : finish;
  }
  const value = runner.cps?.[station.id] ?? runner.cps?.[station.name];
  if (value != null && value !== '') return value;
  if (station.type === 'START') return checkedInTime(runner);
  return null;
}

export function hasPassedStation(runner, station) {
  return passTimeAt(runner, station) != null;
}

export function isOutOfRace(runner) {
  return runner?.race_status === 'DNS' || runner?.race_status === 'DNF';
}

export function isFinished(runner) {
  return Boolean(runner?.finish) || runner?.race_status === 'FINISHED';
}

export function furthestPassedIndex(runner, route) {
  let index = -1;
  (route || []).forEach((station, i) => {
    if (hasPassedStation(runner, station)) index = i;
  });
  return index;
}

export function formatPassTime(value) {
  if (value == null || value === '') return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatCutoff(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Per-CP passed/remaining counts and between-CP live segment occupancy.
 * Segment membership uses each runner's furthest passed CP and excludes
 * DNS, DNF, and finished runners.
 *
 * When `routeForRunner` is provided (All-categories view), furthest-CP
 * lookup uses that runner's own ordered route, then maps onto `route`.
 */
export function computeCheckpointProgress(runners, route, routeForRunner) {
  const nodes = (route || []).map((station) => ({
    station,
    passed: [],
    remaining: [],
    inSegment: [],
  }));
  const segments = [];
  for (let i = 0; i < nodes.length - 1; i += 1) {
    segments.push({
      from: nodes[i].station,
      to: nodes[i + 1].station,
      runners: [],
    });
  }

  (runners || []).forEach((runner) => {
    nodes.forEach((node) => {
      if (hasPassedStation(runner, node.station)) node.passed.push(runner);
      else if (runner.race_status !== 'DNS') node.remaining.push(runner);
    });

    if (isOutOfRace(runner) || isFinished(runner)) return;

    const runnerRoute = typeof routeForRunner === 'function'
      ? (routeForRunner(runner) || route)
      : route;
    const furthest = furthestPassedIndex(runner, runnerRoute);
    if (furthest < 0) return;

    const current = runnerRoute[furthest];
    const nodeIndex = nodes.findIndex((node) => node.station.id === current.id);
    if (nodeIndex < 0) return;
    nodes[nodeIndex].inSegment.push(runner);
    if (nodeIndex < segments.length) segments[nodeIndex].runners.push(runner);
  });

  return { nodes, segments };
}

export function sortRunnersByBib(runners) {
  return [...(runners || [])].sort((a, b) => {
    const bibA = Number(a.bib);
    const bibB = Number(b.bib);
    if (!Number.isNaN(bibA) && !Number.isNaN(bibB)) return bibA - bibB;
    return String(a.bib || '').localeCompare(String(b.bib || ''), undefined, { numeric: true });
  });
}
