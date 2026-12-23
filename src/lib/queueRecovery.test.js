import { describe, expect, test } from 'vitest';
import { restoreDeadLetters } from './queueRecovery';

const pending = [{ id: 'scan_p', bib: '1001', type: 'CP', attempts: 2 }];
const dead = [
  { id: 'scan_d1', bib: '1002', type: 'FINISH', attempts: 20 },
  { id: 'scan_d2', bib: '1003', type: 'CHECKIN', attempts: 21 },
];

describe('restoreDeadLetters', () => {
  test('moves one failed scan back into the pending queue and resets attempts', () => {
    const next = restoreDeadLetters(dead, pending, ['scan_d1']);

    expect(next.pending).toEqual([
      pending[0],
      { id: 'scan_d1', bib: '1002', type: 'FINISH', attempts: 0 },
    ]);
    expect(next.deadLetters).toEqual([dead[1]]);
  });

  test('moves every dead-letter scan back when no id list is given', () => {
    const next = restoreDeadLetters(dead, pending);

    expect(next.pending.map((item) => item.id)).toEqual(['scan_p', 'scan_d1', 'scan_d2']);
    expect(next.pending.every((item) => item.id === 'scan_p' || item.attempts === 0)).toBe(true);
    expect(next.deadLetters).toEqual([]);
  });

  test('does not duplicate a scan that is already pending', () => {
    const next = restoreDeadLetters(
      [{ id: 'scan_p', bib: '1001', type: 'CP', attempts: 20 }],
      pending,
      ['scan_p']
    );

    expect(next.pending).toEqual(pending);
    expect(next.deadLetters).toEqual([]);
  });
});
