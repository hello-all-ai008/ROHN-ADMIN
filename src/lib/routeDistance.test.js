import { describe, expect, test } from 'vitest';
import {
  computePinDistances,
  distanceAlongRouteKm,
  haversineKm,
} from './routeDistance';

const START = { lat: 18.79, lng: 98.98 };
const MID = { lat: 18.80, lng: 98.99 };
const END = { lat: 18.81, lng: 99.00 };

describe('haversineKm', () => {
  test('is zero for the same point and positive between two points', () => {
    expect(haversineKm(START, START)).toBe(0);
    expect(haversineKm(START, END)).toBeGreaterThan(2);
  });
});

describe('distanceAlongRouteKm', () => {
  const track = [START, MID, END];

  test('returns near-zero at the GPX start and grows along the track', () => {
    expect(distanceAlongRouteKm(START, track)).toBeLessThan(0.05);
    const mid = distanceAlongRouteKm(MID, track);
    const end = distanceAlongRouteKm(END, track);
    expect(mid).toBeGreaterThan(1);
    expect(end).toBeGreaterThan(mid);
  });

  test('projects an offset pin onto the nearest track segment', () => {
    const offset = { lat: MID.lat + 0.001, lng: MID.lng };
    const along = distanceAlongRouteKm(offset, track);
    const atMid = distanceAlongRouteKm(MID, track);
    expect(Math.abs(along - atMid)).toBeLessThan(0.2);
  });
});

describe('computePinDistances', () => {
  const stations = [
    { id: 'start', name: 'Start', sequence_order: 1 },
    { id: 'cp1', name: 'CP1', sequence_order: 2 },
    { id: 'fin', name: 'Finish', sequence_order: 3 },
  ];

  test('uses straight-line distance between consecutive pins when no GPX is loaded', () => {
    const result = computePinDistances(stations, {
      start: START,
      fin: END,
    }, []);
    expect(result.mode).toBe('straight');
    expect(result.label).toBe('ระยะทางตรง');
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].cumulativeKm).toBe(0);
    expect(result.rows[1].segmentKm).toBeCloseTo(haversineKm(START, END), 5);
    expect(result.totalKm).toBeCloseTo(result.rows[1].segmentKm, 5);
  });

  test('places a loop finish at the loop length when only start and finish are pinned', () => {
    const loop = [START, MID, END, MID, START];
    const result = computePinDistances(
      stations.filter((station) => station.id !== 'cp1'),
      { start: START, fin: START },
      loop
    );
    const loopKm = haversineKm(START, MID) + haversineKm(MID, END) + haversineKm(END, MID) + haversineKm(MID, START);
    expect(result.rows[0].cumulativeKm).toBeLessThan(0.05);
    expect(result.rows[1].cumulativeKm).toBeCloseTo(loopKm, 1);
    expect(result.rows[1].segmentKm).toBeGreaterThan(1);
  });

  test('keeps a loop finish on the later visit of the same place', () => {
    const loop = [START, MID, END, MID, START];
    const result = computePinDistances(stations, {
      start: START,
      cp1: MID,
      fin: START,
    }, loop);
    const loopKm = haversineKm(START, MID) + haversineKm(MID, END) + haversineKm(END, MID) + haversineKm(MID, START);
    expect(result.rows[0].cumulativeKm).toBeLessThan(0.05);
    expect(result.rows[2].cumulativeKm).toBeGreaterThan(result.rows[1].cumulativeKm);
    expect(result.rows[2].cumulativeKm).toBeCloseTo(loopKm, 1);
    expect(result.rows[2].segmentKm).toBeGreaterThan(1);
  });

  test('keeps a loop finish when the pin is slightly closer to the start pass', () => {
    const openEnd = { lat: START.lat + 0.00008, lng: START.lng };
    const loop = [START, MID, END, MID, openEnd];
    const finishPin = { lat: START.lat - 0.00002, lng: START.lng };
    const result = computePinDistances(
      stations.filter((station) => station.id !== 'cp1'),
      { start: START, fin: finishPin },
      loop
    );
    const loopKm = haversineKm(START, MID) + haversineKm(MID, END) + haversineKm(END, MID) + haversineKm(MID, openEnd);
    expect(haversineKm(finishPin, openEnd) - haversineKm(finishPin, START)).toBeGreaterThan(0.005);
    expect(result.rows[1].cumulativeKm).toBeCloseTo(loopKm, 1);
  });

  test('keeps an offset pin on the nearest point of one dense-track visit', () => {
    const dense = [];
    for (let i = 0; i <= 400; i += 1) {
      dense.push({
        lat: START.lat + (END.lat - START.lat) * (i / 400),
        lng: START.lng + (END.lng - START.lng) * (i / 400),
      });
    }
    const offsetPin = { lat: MID.lat + 0.0009, lng: MID.lng };
    const nearest = distanceAlongRouteKm(offsetPin, dense);
    const later = distanceAlongRouteKm(offsetPin, dense, nearest - 0.2, true);
    expect(Math.abs(later - nearest)).toBeLessThan(0.005);
  });

  test('does not walk a later pin forward along short GPX steps', () => {
    const dense = [];
    for (let i = 0; i <= 20; i += 1) {
      dense.push({ lat: START.lat + (END.lat - START.lat) * (i / 20), lng: START.lng + (END.lng - START.lng) * (i / 20) });
    }
    const result = computePinDistances(stations, {
      start: START,
      cp1: MID,
      fin: END,
    }, dense);
    const midKm = haversineKm(START, MID);
    const endKm = haversineKm(START, END);
    expect(result.rows[1].cumulativeKm).toBeCloseTo(midKm, 2);
    expect(result.rows[1].cumulativeKm).toBeLessThan(endKm - 0.5);
    expect(result.rows[2].cumulativeKm).toBeCloseTo(endKm, 2);
  });

  test('uses GPX along-track distance from the route start', () => {
    const result = computePinDistances(stations, {
      start: START,
      cp1: MID,
      fin: END,
    }, [START, MID, END]);
    expect(result.mode).toBe('gpx');
    expect(result.label).toBe('ตามเส้น GPX');
    expect(result.rows[0].cumulativeKm).toBeLessThan(0.05);
    expect(result.rows[1].segmentKm).toBeGreaterThan(1);
    expect(result.rows[2].cumulativeKm).toBeGreaterThan(result.rows[1].cumulativeKm);
    expect(result.totalKm).toBeCloseTo(result.rows[2].cumulativeKm, 5);
  });
});
