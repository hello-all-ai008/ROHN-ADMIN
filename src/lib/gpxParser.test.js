import { describe, expect, test } from 'vitest';
import {
  matchWaypointsToStations,
  parseGpx,
  routeDistanceKm,
  simplifyRoutePoints,
} from './gpxParser';

const SAMPLE_GPX = `<?xml version="1.0"?>
<gpx version="1.1">
  <wpt lat="18.7901" lon="98.9850"><name>Start Gate</name></wpt>
  <wpt lat="18.8010" lon="98.9900"><name><![CDATA[CP1 Ridge]]></name></wpt>
  <wpt lat="bad" lon="98.9900"><name>Broken</name></wpt>
  <trk>
    <name>MKT25</name>
    <trkseg>
      <trkpt lat="18.7901" lon="98.9850"></trkpt>
      <trkpt lat="18.7950" lon="98.9870"></trkpt>
      <trkpt lat="18.8010" lon="98.9900"></trkpt>
    </trkseg>
  </trk>
  <rte>
    <rtept lat="1" lon="1"></rtept>
    <rtept lat="2" lon="2"></rtept>
  </rte>
</gpx>`;

describe('parseGpx', () => {
  test('reads track points, named waypoints, and ignores invalid coords', () => {
    const parsed = parseGpx(SAMPLE_GPX);
    expect(parsed.source).toBe('trkpt');
    expect(parsed.points).toEqual([
      { lat: 18.7901, lng: 98.985 },
      { lat: 18.795, lng: 98.987 },
      { lat: 18.801, lng: 98.99 },
    ]);
    expect(parsed.waypoints).toEqual([
      { lat: 18.7901, lng: 98.985, name: 'Start Gate' },
      { lat: 18.801, lng: 98.99, name: 'CP1 Ridge' },
    ]);
    expect(parsed.distanceKm).toBeGreaterThan(1);
  });

  test('falls back to route points when the file has no track', () => {
    const parsed = parseGpx(`
      <gpx>
        <rte>
          <rtept lat="13.7563" lon="100.5018" />
          <rtept lat="13.7600" lon="100.5100" />
        </rte>
      </gpx>
    `);
    expect(parsed.source).toBe('rtept');
    expect(parsed.points).toHaveLength(2);
    expect(parsed.waypoints).toEqual([]);
  });

  test('returns empty geometry for blank or non-GPX text', () => {
    expect(parseGpx('')).toEqual({ points: [], waypoints: [], distanceKm: 0, source: null });
    expect(parseGpx('<html></html>').points).toEqual([]);
  });
});

describe('routeDistanceKm', () => {
  test('is zero for fewer than two points', () => {
    expect(routeDistanceKm([])).toBe(0);
    expect(routeDistanceKm([{ lat: 18.79, lng: 98.98 }])).toBe(0);
  });
});

describe('simplifyRoutePoints', () => {
  test('keeps endpoints and caps the stored polyline length', () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ lat: i, lng: i }));
    const simplified = simplifyRoutePoints(points, 5);
    expect(simplified).toHaveLength(5);
    expect(simplified[0]).toEqual(points[0]);
    expect(simplified[simplified.length - 1]).toEqual(points[points.length - 1]);
  });
});

describe('matchWaypointsToStations', () => {
  test('pins stations whose names match GPX waypoints', () => {
    const pins = matchWaypointsToStations(
      [
        { lat: 18.79, lng: 98.98, name: 'Start Gate' },
        { lat: 18.80, lng: 98.99, name: 'CP1 Ridge' },
      ],
      [
        { id: 'st-start', name: 'Start Gate' },
        { id: 'st-cp1', name: 'CP1 Ridge' },
        { id: 'st-fin', name: 'Finish' },
      ]
    );
    expect(pins).toEqual({
      'st-start': { lat: 18.79, lng: 98.98 },
      'st-cp1': { lat: 18.80, lng: 98.99 },
    });
  });
});
