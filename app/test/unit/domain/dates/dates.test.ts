import { describe, expect, it } from 'vitest';
import { addMonths, daysBetween, formatMonthsPl, monthsBetween } from '@/domain/dates';

describe('daysBetween', () => {
  it('counts whole calendar days', () => {
    expect(daysBetween('2026-06-17', '2026-07-01')).toBe(14);
    expect(daysBetween('2026-07-01', '2026-07-01')).toBe(0);
  });
  it('is negative when the second date is earlier', () => {
    expect(daysBetween('2026-07-02', '2026-07-01')).toBe(-1);
  });
  it('handles leap years and year boundaries', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2025-02-28', '2025-03-01')).toBe(1);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
  });
});

describe('addMonths', () => {
  it('keeps the day of month', () => {
    expect(addMonths('2024-07-01', 24)).toBe('2026-07-01');
    expect(addMonths('2024-08-31', 24)).toBe('2026-08-31');
  });
  it('clamps to the end of the target month', () => {
    expect(addMonths('2024-02-29', 24)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
  });
  it('crosses year boundaries and supports negative and zero offsets', () => {
    expect(addMonths('2025-11-15', 3)).toBe('2026-02-15');
    expect(addMonths('2026-02-15', -3)).toBe('2025-11-15');
    expect(addMonths('2026-02-15', 0)).toBe('2026-02-15');
  });
});

describe('monthsBetween', () => {
  it('returns whole months and remaining days', () => {
    expect(monthsBetween('2024-07-01', '2026-07-01')).toEqual({ months: 24, extraDays: 0 });
    expect(monthsBetween('2024-06-30', '2026-07-01')).toEqual({ months: 24, extraDays: 1 });
    expect(monthsBetween('2024-02-29', '2026-07-01')).toEqual({ months: 28, extraDays: 2 });
  });
  it('does not count a month that is not complete', () => {
    expect(monthsBetween('2026-06-15', '2026-07-14')).toEqual({ months: 0, extraDays: 29 });
    expect(monthsBetween('2026-05-15', '2026-07-14')).toEqual({ months: 1, extraDays: 29 });
  });
  it('handles clamped month ends', () => {
    expect(monthsBetween('2026-01-31', '2026-02-28')).toEqual({ months: 1, extraDays: 0 });
  });
  it('returns zero months for the same day and for a later purchase date', () => {
    expect(monthsBetween('2026-07-01', '2026-07-01')).toEqual({ months: 0, extraDays: 0 });
    expect(monthsBetween('2026-07-05', '2026-07-01')).toEqual({ months: 0, extraDays: -4 });
  });
});

describe('formatMonthsPl', () => {
  it('formats months with optional extra days', () => {
    expect(formatMonthsPl({ months: 24, extraDays: 0 })).toBe('24 mies.');
    expect(formatMonthsPl({ months: 24, extraDays: 1 })).toBe('24 mies. i 1 dzień');
    expect(formatMonthsPl({ months: 24, extraDays: 3 })).toBe('24 mies. i 3 dni');
  });
});
