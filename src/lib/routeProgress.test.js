import { describe, expect, test } from 'vitest';
import {
  buildCategoryRoute,
  computeCheckpointProgress,
  furthestPassedIndex,
  hasPassedStation,
  runnerBelongsToCategory,
} from './routeProgress';

const START = { id: 'st-start', name: 'Start', type: 'START', sequence_order: 1 };
const CP1 = { id: 'st-cp1', name: 'CP1', type: 'CP', sequence_order: 2 };
const CP2 = { id: 'st-cp2', name: 'CP2', type: 'CP', sequence_order: 3 };
const FINISH = { id: 'st-fin', name: 'Finish', type: 'FINISH', sequence_order: 4 };
const ROUTE = [START, CP1, CP2, FINISH];

function runner(partial) {
  return { bib: '1001', name: 'ทดสอบ', cps: {}, ...partial };
}

describe('buildCategoryRoute', () => {
  test('orders a category route from checkpoint + stations', () => {
    const route = buildCategoryRoute(
      'cat-25',
      [
        { category_id: 'cat-25', station_id: 'st-cp1', sequence_order: 2, stations: { name: 'CP1', type: 'CP' } },
        { category_id: 'cat-10', station_id: 'st-other', sequence_order: 1, stations: { name: 'Other', type: 'CP' } },
        { category_id: 'cat-25', station_id: 'st-start', sequence_order: 1, cutoff_time: '2026-12-23T00:00:00Z', stations: { name: 'Start', type: 'START' } },
      ],
      [START, CP1]
    );
    expect(route.map((st) => st.id)).toEqual(['st-start', 'st-cp1']);
    expect(route[0].cutoff_time).toBe('2026-12-23T00:00:00Z');
  });
});

describe('computeCheckpointProgress', () => {
  const field = [
    runner({ bib: '1001', cps: { 'st-start': 1 } }),
    runner({ bib: '1002', cps: { 'st-start': 1, 'st-cp1': 2 } }),
    runner({ bib: '1003', cps: { 'st-start': 1, 'st-cp1': 2, 'st-cp2': 3 } }),
    runner({ bib: '1004', cps: { 'st-start': 1, 'st-cp1': 2 }, finish: 9 }),
    runner({ bib: '1005', cps: { 'st-start': 1 }, race_status: 'DNF' }),
    runner({ bib: '1006', race_status: 'DNS' }),
    runner({ bib: '1007', cps: {} }),
  ];

  test('counts passed and remaining runners at each CP', () => {
    const { nodes } = computeCheckpointProgress(field, ROUTE);
    expect(nodes[0].passed.map((r) => r.bib)).toEqual(['1001', '1002', '1003', '1004', '1005']);
    expect(nodes[1].passed.map((r) => r.bib)).toEqual(['1002', '1003', '1004']);
    expect(nodes[1].remaining.map((r) => r.bib)).toEqual(['1001', '1005', '1007']);
    expect(nodes[3].passed.map((r) => r.bib)).toEqual(['1004']);
  });

  test('places live runners in the segment after their furthest passed CP', () => {
    const { nodes, segments } = computeCheckpointProgress(field, ROUTE);
    expect(segments[0].runners.map((r) => r.bib)).toEqual(['1001']);
    expect(segments[1].runners.map((r) => r.bib)).toEqual(['1002']);
    expect(segments[2].runners.map((r) => r.bib)).toEqual(['1003']);
    expect(nodes[0].inSegment.map((r) => r.bib)).toEqual(['1001']);
    expect(nodes[1].inSegment.map((r) => r.bib)).toEqual(['1002']);
  });

  test('excludes DNS, DNF, and finished runners from live segments', () => {
    const { segments } = computeCheckpointProgress(field, ROUTE);
    const liveBibs = segments.flatMap((seg) => seg.runners.map((r) => r.bib));
    expect(liveBibs).not.toContain('1004');
    expect(liveBibs).not.toContain('1005');
    expect(liveBibs).not.toContain('1006');
    expect(liveBibs).not.toContain('1007');
  });

  test('uses a skipped later CP as the furthest passed point', () => {
    const skipped = runner({ bib: '2001', cps: { 'st-start': 1, 'st-cp2': 3 } });
    expect(furthestPassedIndex(skipped, ROUTE)).toBe(2);
    expect(hasPassedStation(skipped, CP1)).toBe(false);
    const { segments } = computeCheckpointProgress([skipped], ROUTE);
    expect(segments[2].runners.map((r) => r.bib)).toEqual(['2001']);
  });

  test('counts check-in as passing START when cps has no START scan', () => {
    const checkedIn = runner({
      bib: '3001',
      registration_status: 'CHECKED_IN',
      checked_in_at: '2026-12-23T00:10:00.000Z',
    });
    expect(hasPassedStation(checkedIn, START)).toBe(true);
    const { nodes, segments } = computeCheckpointProgress([checkedIn], ROUTE);
    expect(nodes[0].passed.map((r) => r.bib)).toEqual(['3001']);
    expect(segments[0].runners.map((r) => r.bib)).toEqual(['3001']);
  });
});

describe('runnerBelongsToCategory', () => {
  test('does not treat 25K as a match for category 5K', () => {
    const fiveK = { id: 'cat-5', name: '5K' };
    expect(runnerBelongsToCategory({ cat: '25K' }, fiveK)).toBe(false);
    expect(runnerBelongsToCategory({ cat: '5K' }, fiveK)).toBe(true);
    expect(runnerBelongsToCategory({ category_id: 'cat-25', cat: '5K' }, fiveK)).toBe(false);
  });

  test('matches imported cat_name and formatted cat labels', () => {
    const softRock = { id: 'cat-sr', name: 'Soft Rock', distance_km: 5, unit: 'KM' };
    expect(runnerBelongsToCategory({ cat_name: 'Soft Rock', cat: '5 KM : Soft Rock' }, softRock)).toBe(true);
    expect(runnerBelongsToCategory({ cat: '5 KM : Soft Rock' }, softRock)).toBe(true);
    expect(runnerBelongsToCategory({ cat: '25 KM : Soft Rock Trail' }, softRock)).toBe(false);
  });

  test('does not match the same category name at a different distance', () => {
    const tenK = { id: 'cat-10', name: 'Soft Rock', distance_km: 10, unit: 'KM' };
    expect(runnerBelongsToCategory({ cat_name: 'Soft Rock', cat: '10 KM : Soft Rock' }, tenK)).toBe(true);
    expect(runnerBelongsToCategory({ cat_name: 'Soft Rock', cat: '5 KM : Soft Rock', distance: 5 }, tenK)).toBe(false);
  });

  test('does not match the same distance number across different units', () => {
    const tenKm = { id: 'cat-10k', name: 'Soft Rock', distance_km: 10, unit: 'KM' };
    expect(runnerBelongsToCategory({
      cat_name: 'Soft Rock',
      cat: '10 MI : Soft Rock',
      distance: 10,
      unit: 'MI',
    }, tenKm)).toBe(false);
  });
});
