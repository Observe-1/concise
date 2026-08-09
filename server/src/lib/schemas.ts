import { z } from 'zod';

/** 10^15 minor units — far below Number.MAX_SAFE_INTEGER. */
export const MAX_MINOR = 1_000_000_000_000_000;

export const valueMinorSchema = z.number().int().min(0).max(MAX_MINOR);

/**
 * Date.parse silently rolls calendar overflow into the next month (e.g.
 * '2024-04-31' becomes 1 May), so it can't reject invalid calendar dates —
 * only a round-trip through Date.UTC's own normalisation can catch that.
 */
function isRealCalendarDate(s: string): boolean {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export const dateStringSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
  .refine(isRealCalendarDate, 'Not a real calendar date')
  .refine((s) => s >= '1900-01-01', 'Date too far in the past');
