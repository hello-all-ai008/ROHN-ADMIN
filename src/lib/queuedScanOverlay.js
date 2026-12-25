function hasTime(value) {
  return value != null && value !== '';
}

function findRunnerIndex(runners, item) {
  if (item?.runnerId) {
    const byId = runners.findIndex((runner) => runner?.id === item.runnerId);
    if (byId !== -1) return byId;
  }
  const bib = item?.bib == null ? '' : String(item.bib).trim();
  if (!bib) return -1;
  return runners.findIndex((runner) => String(runner?.bib || '').trim() === bib);
}

function applyQueuedScan(runner, item) {
  if (!item || item.isRescan || item.time == null) return runner;

  if (item.type === 'CHECKIN') {
    if (hasTime(runner.checkin) || hasTime(runner.checked_in_at)) return runner;
    return {
      ...runner,
      checkin: item.time,
      registration_status: 'CHECKED_IN',
      checked_in_by: item.operator || runner.checked_in_by || null,
    };
  }

  if (item.type === 'FINISH') {
    if (hasTime(runner.finish)) return runner;
    return { ...runner, finish: item.time };
  }

  if (item.type === 'CP' && item.stationId) {
    const cps = runner.cps && typeof runner.cps === 'object' ? runner.cps : {};
    if (hasTime(cps[item.stationId])) return runner;
    return { ...runner, cps: { ...cps, [item.stationId]: item.time } };
  }

  return runner;
}

export function overlayQueuedScans(runners, pendingQueue = [], deadLetterQueue = []) {
  if (!Array.isArray(runners) || runners.length === 0) return runners;

  const items = [
    ...(Array.isArray(pendingQueue) ? pendingQueue : []),
    ...(Array.isArray(deadLetterQueue) ? deadLetterQueue : []),
  ];
  if (items.length === 0) return runners;

  const next = runners.map((runner) => ({
    ...runner,
    cps: runner?.cps && typeof runner.cps === 'object' ? { ...runner.cps } : {},
  }));

  items.forEach((item) => {
    const index = findRunnerIndex(next, item);
    if (index === -1) return;
    next[index] = applyQueuedScan(next[index], item);
  });

  return next;
}
