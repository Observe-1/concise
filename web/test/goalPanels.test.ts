import { describe, expect, it } from 'vitest';
import type { GoalDto, HistoryPointDto } from '@api';
import {
  buildAchievedPanel, buildDeadlinePanel, buildNowPanel, roughDuration,
} from '../src/lib/goalPanels.js';

const DAY = 86_400_000;
const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
// Identity formatter so assertions read the raw ISO date, not a locale string.
const formatLong = (iso: string) => iso;

function goal(over: Partial<GoalDto>): GoalDto {
  return {
    id: 1, name: 'House deposit', goalType: 'net_worth', targetMinor: 150_000_00, liabilityId: null,
    liabilityName: null, baselineMinor: null, targetDate: null, notes: null, showOnPrediction: true,
    currentMinor: 70_509_29, progressPct: 47, etaISO: null, suggestedMonthlyMinor: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

function point(date: string, netWorth: number): HistoryPointDto {
  return { date, assetsMinor: netWorth, liabilitiesMinor: 0, netWorthMinor: netWorth, trendMinor: netWorth };
}

describe('roughDuration', () => {
  const from = '2026-01-01';

  it('uses days for anything under 45 days', () => {
    expect(roughDuration(from, addDays(from, 1))).toBe('1 day');
    expect(roughDuration(from, addDays(from, 9))).toBe('9 days');
    expect(roughDuration(from, addDays(from, 44))).toBe('44 days');
  });

  it('switches to months from 45 days, up to 24 months', () => {
    expect(roughDuration(from, addDays(from, 45))).toBe('1 month');
    expect(roughDuration(from, addDays(from, 60))).toBe('2 months');
    expect(roughDuration(from, addDays(from, 500))).toBe('16 months');
  });

  it('switches to years (+ leftover months) from 24 months', () => {
    expect(roughDuration(from, addDays(from, 731))).toBe('2 years');
    expect(roughDuration(from, addDays(from, 1000))).toBe('2y 9m');
  });

  it('treats a non-positive gap as no time', () => {
    expect(roughDuration(from, from)).toBe('no time');
    expect(roughDuration(from, addDays(from, -5))).toBe('no time');
  });
});

describe('buildNowPanel', () => {
  it('shows the real portfolio as of today', () => {
    const panel = buildNowPanel(point('2026-06-11', 70_509_29), 'USD');
    expect(panel.title).toBe('Now');
    expect(panel.sections).toHaveLength(1);
    expect(panel.sections[0]!.heading).toBe('As of today');
    expect(panel.sections[0]!.rows.map((r) => r.label)).toEqual(['Assets', 'Liabilities', 'Net worth']);
  });

  it('has no sections without a today point', () => {
    expect(buildNowPanel(undefined, 'USD').sections).toEqual([]);
  });
});

// BUG (screenshot report): hovering the gold DEADLINE line used to show the
// green ACHIEVED projection under a "Currently predicted" heading, with the
// deadline itself buried in a footnote — confusing and, when the two dates
// disagree, actively misleading about what happens "by my deadline".
describe('buildDeadlinePanel', () => {
  const deadline = '2030-07-14';
  const g = goal({ targetMinor: 150_000_00, targetDate: deadline });

  it('shows the portfolio and percent AT the deadline itself, not at today or the achieved date', () => {
    const achieved = addDays(deadline, 1000);
    const panel = buildDeadlinePanel(g, point(deadline, 90_000_00), achieved, 'USD', formatLong);
    expect(panel.title).toBe('House deposit');
    expect(panel.sections[0]!.heading).toBe('Projected on your deadline');
    expect(panel.sections[0]!.sub).toBe(deadline);
    expect(panel.sections[0]!.rows.find((r) => r.label === 'Goal')?.value).toBe('60%'); // 90,000 / 150,000
  });

  it('flags a goal projected to be met before the deadline, naming the earlier date', () => {
    const achieved = addDays(deadline, -60); // 2 months early
    const panel = buildDeadlinePanel(g, point(deadline, 150_000_00), achieved, 'USD', formatLong);
    expect(panel.footnote).toBe(`✓ Projected to be met 2 months early, on ${achieved}`);
  });

  it('flags a goal projected to be met exactly on the deadline', () => {
    const panel = buildDeadlinePanel(g, point(deadline, 150_000_00), deadline, 'USD', formatLong);
    expect(panel.footnote).toBe('✓ Projected to be met right on this date');
  });

  it('flags a goal projected to miss the deadline, naming the later date it will actually land', () => {
    const achieved = addDays(deadline, 1000); // 2y 9m late
    const panel = buildDeadlinePanel(g, point(deadline, 90_000_00), achieved, 'USD', formatLong);
    expect(panel.footnote).toBe(`Projected to actually reach this 2y 9m later, on ${achieved}`);
  });

  it('flags a goal not projected to be met at all within the visible window', () => {
    const panel = buildDeadlinePanel(g, point(deadline, 90_000_00), null, 'USD', formatLong);
    expect(panel.footnote).toBe('Not projected to be met within this range');
  });

  it('omits the Goal percent for a payoff goal (not derivable from portfolio totals) but still gives a status', () => {
    const payoff = goal({ goalType: 'liability_payoff', targetMinor: 0, targetDate: deadline });
    const achieved = addDays(deadline, -60);
    const panel = buildDeadlinePanel(payoff, point(deadline, 90_000_00), achieved, 'USD', formatLong);
    expect(panel.sections[0]!.rows.some((r) => r.label === 'Goal')).toBe(false);
    expect(panel.footnote).toContain('✓');
  });
});

describe('buildAchievedPanel', () => {
  const deadline = '2030-07-14';
  const g = goal({ targetMinor: 150_000_00, targetDate: deadline });

  it('always shows Goal: 100% at the achieved point, by definition of the line', () => {
    const achieved = addDays(deadline, 1000);
    const panel = buildAchievedPanel(g, point(achieved, 150_113_11), 'USD', formatLong);
    expect(panel.sections[0]!.heading).toBe('Projected to be achieved');
    expect(panel.sections[0]!.sub).toBe(achieved);
    expect(panel.sections[0]!.rows.find((r) => r.label === 'Goal')?.value).toBe('100%');
  });

  it('compares a late achieved date to the deadline', () => {
    const achieved = addDays(deadline, 1000);
    const panel = buildAchievedPanel(g, point(achieved, 150_000_00), 'USD', formatLong);
    expect(panel.footnote).toBe(`2y 9m after your ${deadline} deadline`);
  });

  it('compares an early achieved date to the deadline', () => {
    const achieved = addDays(deadline, -60);
    const panel = buildAchievedPanel(g, point(achieved, 150_000_00), 'USD', formatLong);
    expect(panel.footnote).toBe(`✓ 2 months ahead of your ${deadline} deadline`);
  });

  it('marks an exact match on the deadline distinctly', () => {
    const panel = buildAchievedPanel(g, point(deadline, 150_000_00), 'USD', formatLong);
    expect(panel.footnote).toBe(`✓ Right on your ${deadline} deadline`);
  });

  it('has no footnote without a deadline set', () => {
    const noDeadline = goal({ targetMinor: 150_000_00, targetDate: null });
    const panel = buildAchievedPanel(noDeadline, point(addDays(deadline, 1000), 150_113_11), 'USD', formatLong);
    expect(panel.footnote).toBeUndefined();
  });
});
