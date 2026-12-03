import { describe, expect, it } from 'vitest';
import { isInsideWindow, knownIssuePolicyRef } from '@/domain/known-issues';

describe('isInsideWindow', () => {
  it('is true without a window', () => {
    expect(isInsideWindow(undefined, '2020-01-01')).toBe(true);
    expect(isInsideWindow({}, '2020-01-01')).toBe(true);
  });
  it('treats purchasedFrom as an inclusive lower bound (Nexon X15)', () => {
    const w = { purchasedFrom: '2025-10-01' };
    expect(isInsideWindow(w, '2025-09-30')).toBe(false);
    expect(isInsideWindow(w, '2025-10-01')).toBe(true);
    expect(isInsideWindow(w, '2026-06-01')).toBe(true);
  });
  it('treats purchasedTo as an inclusive upper bound (SonicWave)', () => {
    const w = { purchasedTo: '2024-10-31' };
    expect(isInsideWindow(w, '2024-10-31')).toBe(true);
    expect(isInsideWindow(w, '2024-11-01')).toBe(false);
    expect(isInsideWindow(w, '2023-01-01')).toBe(true);
  });
  it('supports both bounds', () => {
    const w = { purchasedFrom: '2025-01-01', purchasedTo: '2025-06-30' };
    expect(isInsideWindow(w, '2024-12-31')).toBe(false);
    expect(isInsideWindow(w, '2025-03-01')).toBe(true);
    expect(isInsideWindow(w, '2025-07-01')).toBe(false);
  });
});

describe('knownIssuePolicyRef', () => {
  it('maps classes to policy IDs', () => {
    expect(knownIssuePolicyRef('qualifying')).toBe('CMP-3');
    expect(knownIssuePolicyRef('excluding')).toBe('CMP-4');
    expect(knownIssuePolicyRef('info')).toBeNull();
    expect(knownIssuePolicyRef('none')).toBeNull();
  });
});
