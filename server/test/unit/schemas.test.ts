import { describe, expect, it } from 'vitest';
import { dateStringSchema } from '../../src/lib/schemas.js';

describe('dateStringSchema', () => {
  it('accepts real calendar dates, including leap days', () => {
    expect(dateStringSchema.safeParse('2024-02-29').success).toBe(true); // leap year
    expect(dateStringSchema.safeParse('2026-06-11').success).toBe(true);
    expect(dateStringSchema.safeParse('2026-01-31').success).toBe(true);
  });

  it('rejects dates that overflow their month, even though Date.parse silently rolls them forward', () => {
    expect(dateStringSchema.safeParse('2024-04-31').success).toBe(false); // April has 30 days
    expect(dateStringSchema.safeParse('2023-02-29').success).toBe(false); // not a leap year
    expect(dateStringSchema.safeParse('2024-13-01').success).toBe(false); // no 13th month
    expect(dateStringSchema.safeParse('2024-00-15').success).toBe(false);
    expect(dateStringSchema.safeParse('2024-06-00').success).toBe(false);
  });

  it('rejects malformed strings and out-of-range years', () => {
    expect(dateStringSchema.safeParse('not-a-date').success).toBe(false);
    expect(dateStringSchema.safeParse('2026/06/11').success).toBe(false);
    expect(dateStringSchema.safeParse('1899-12-31').success).toBe(false);
  });
});
