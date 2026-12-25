import { describe, expect, test } from 'vitest';
import { overlayQueuedScans } from './queuedScanOverlay';

const SCAN_TIME = 1_700_000_000_123;
const SERVER_TIME = 1_700_000_000_050;
const LATER_SERVER_TIME = 1_700_000_000_999;

const runner = (overrides = {}) => ({
  id: 'runner-1',
  bib: '1001',
  name: 'สมชาย ใจดี',
  checkin: null,
  checked_in_at: null,
  registration_status: 'PRE_REGISTERED',
  cps: {},
  finish: null,
  ...overrides,
});

describe('overlayQueuedScans', () => {
  test('shows a pending CP scan after the server list is reloaded without that time', () => {
    const next = overlayQueuedScans(
      [runner()],
      [{ id: 'scan_1', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A1', time: SCAN_TIME }],
      []
    );

    expect(next[0].cps.A1).toBe(SCAN_TIME);
  });

  test('shows a dead-letter CP scan the same way as a pending scan', () => {
    const next = overlayQueuedScans(
      [runner()],
      [],
      [{ id: 'scan_d', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A2', time: SCAN_TIME }]
    );

    expect(next[0].cps.A2).toBe(SCAN_TIME);
  });

  test('uses the queued item stored scan time, not a later reload clock', () => {
    const next = overlayQueuedScans(
      [runner()],
      [{ id: 'scan_1', type: 'FINISH', runnerId: 'runner-1', bib: '1001', time: SCAN_TIME }],
      []
    );

    expect(next[0].finish).toBe(SCAN_TIME);
    expect(next[0].finish).not.toBe(Date.now());
  });

  test('does not overwrite an earlier server CP time', () => {
    const next = overlayQueuedScans(
      [runner({ cps: { A1: SERVER_TIME } })],
      [{ id: 'scan_1', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A1', time: SCAN_TIME }],
      []
    );

    expect(next[0].cps.A1).toBe(SERVER_TIME);
  });

  test('does not overwrite a server CP time even when the queued scan is earlier', () => {
    const next = overlayQueuedScans(
      [runner({ cps: { A1: LATER_SERVER_TIME } })],
      [{ id: 'scan_1', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A1', time: SCAN_TIME }],
      []
    );

    expect(next[0].cps.A1).toBe(LATER_SERVER_TIME);
  });

  test('does not overwrite an existing server finish or check-in time', () => {
    const next = overlayQueuedScans(
      [runner({
        checkin: SERVER_TIME,
        checked_in_at: new Date(SERVER_TIME).toISOString(),
        registration_status: 'CHECKED_IN',
        finish: SERVER_TIME,
      })],
      [
        { id: 'scan_c', type: 'CHECKIN', runnerId: 'runner-1', bib: '1001', time: SCAN_TIME },
        { id: 'scan_f', type: 'FINISH', runnerId: 'runner-1', bib: '1001', time: SCAN_TIME },
      ],
      []
    );

    expect(next[0].checkin).toBe(SERVER_TIME);
    expect(next[0].finish).toBe(SERVER_TIME);
    expect(next[0].checked_in_at).toBe(new Date(SERVER_TIME).toISOString());
  });

  test('applies a pending check-in using the stored scan time', () => {
    const next = overlayQueuedScans(
      [runner()],
      [{ id: 'scan_c', type: 'CHECKIN', runnerId: 'runner-1', bib: '1001', time: SCAN_TIME, operator: 'สมชาย' }],
      []
    );

    expect(next[0].checkin).toBe(SCAN_TIME);
    expect(next[0].registration_status).toBe('CHECKED_IN');
    expect(next[0].checked_in_by).toBe('สมชาย');
  });

  test('ignores rescan queue items so they cannot change official times', () => {
    const next = overlayQueuedScans(
      [runner({ cps: { A1: SERVER_TIME } })],
      [{
        id: 'scan_r',
        type: 'CP',
        isRescan: true,
        runnerId: 'runner-1',
        bib: '1001',
        stationId: 'A1',
        time: SCAN_TIME,
        firstTime: SERVER_TIME,
      }],
      []
    );

    expect(next[0].cps.A1).toBe(SERVER_TIME);
  });

  test('matches a queued scan by bib when runnerId is missing', () => {
    const next = overlayQueuedScans(
      [runner()],
      [{ id: 'scan_1', type: 'CP', bib: '1001', stationId: 'A3', time: SCAN_TIME }],
      []
    );

    expect(next[0].cps.A3).toBe(SCAN_TIME);
  });

  test('does not apply a queued scan to another event runner that shares a bib', () => {
    const next = overlayQueuedScans(
      [runner({ id: 'runner-other-event', bib: '1001' })],
      [{ id: 'scan_1', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A1', time: SCAN_TIME }],
      []
    );

    expect(next[0].cps.A1).toBeUndefined();
  });

  test('restores other queued CP times after a server cps snapshot replaces the map', () => {
    const next = overlayQueuedScans(
      [runner({ cps: { A1: SERVER_TIME } })],
      [{ id: 'scan_2', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A2', time: SCAN_TIME }],
      []
    );

    expect(next[0].cps.A1).toBe(SERVER_TIME);
    expect(next[0].cps.A2).toBe(SCAN_TIME);
  });

  test('leaves runners unchanged when the queues are empty', () => {
    const runners = [runner({ cps: { A1: SERVER_TIME } })];
    const next = overlayQueuedScans(runners, [], []);

    expect(next).toEqual(runners);
  });

  test('does not mutate the original runner objects', () => {
    const original = runner();
    overlayQueuedScans(
      [original],
      [{ id: 'scan_1', type: 'CP', runnerId: 'runner-1', bib: '1001', stationId: 'A1', time: SCAN_TIME }],
      []
    );

    expect(original.cps).toEqual({});
  });
});
