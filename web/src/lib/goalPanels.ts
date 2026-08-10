import type { GoalDto, HistoryPointDto } from '@api';
import { formatMinor } from './money.js';

export interface PanelRow { label: string; value: string }
export interface PanelSectionData { heading: string; sub?: string; rows: PanelRow[] }
/** `footnote` is a muted caption under the sections — e.g. how a deadline
 *  and the actual projected achievement date compare. */
export interface FlagPanel { title: string; sections: PanelSectionData[]; footnote?: string }

const clampPct = (v: number) => Math.min(100, Math.max(0, Math.round(v)));

/** Assets / liabilities / net worth for a chart point, plus an optional goal
 *  percentage — the rows shown in each section of a flag's detail card. */
function portfolioRows(point: HistoryPointDto, currency: string, goalPct?: number): PanelRow[] {
  const rows: PanelRow[] = [
    { label: 'Assets', value: formatMinor(point.assetsMinor, currency) },
    { label: 'Liabilities', value: formatMinor(point.liabilitiesMinor, currency) },
    { label: 'Net worth', value: formatMinor(point.netWorthMinor, currency) },
  ];
  if (goalPct !== undefined) rows.push({ label: 'Goal', value: `${goalPct}%` });
  return rows;
}

/**
 * A rough, human-scale duration between two dates for a status caption — the
 * coarsest unit that keeps the figure short and readable. `toISO` is assumed
 * on or after `fromISO`; callers pick the argument order for the sign they
 * want ("early" vs "late").
 */
export function roughDuration(fromISO: string, toISO: string): string {
  const days = Math.round((Date.parse(toISO) - Date.parse(fromISO)) / 86_400_000);
  if (days <= 0) return 'no time';
  if (days < 45) return `${days} day${days === 1 ? '' : 's'}`;
  const months = Math.round(days / 30.44);
  if (months < 24) return `${months} month${months === 1 ? '' : 's'}`;
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  return remMonths === 0 ? `${years} year${years === 1 ? '' : 's'}` : `${years}y ${remMonths}m`;
}

/** The Now flag's detail: just the real portfolio at the projection boundary. */
export function buildNowPanel(todayPoint: HistoryPointDto | undefined, currency: string): FlagPanel {
  return {
    title: 'Now',
    sections: todayPoint ? [{ heading: 'As of today', rows: portfolioRows(todayPoint, currency) }] : [],
  };
}

/**
 * A goal's DEADLINE flag (gold line, at the user's `targetDate`): the
 * portfolio as projected ON that date, and whether the goal is actually on
 * track to be met by then — the two things someone hovering "what happens by
 * my deadline" wants to know. `achievedISO` is where the projection actually
 * crosses the target (the green line's date), if it does so within the
 * visible window; it drives the on-track comparison.
 *
 * A payoff goal's percent-complete at an arbitrary date can't be derived from
 * the chart's portfolio-level totals (they cover every holding, not just the
 * one liability), so the Goal row is only shown for a net-worth goal — the
 * on-track footnote covers a payoff goal instead, without inventing a figure.
 */
export function buildDeadlinePanel(
  goal: GoalDto,
  point: HistoryPointDto,
  achievedISO: string | null,
  currency: string,
  formatLong: (iso: string) => string,
): FlagPanel {
  const pct = goal.goalType === 'liability_payoff'
    ? undefined
    : (goal.targetMinor > 0 ? clampPct((point.netWorthMinor / goal.targetMinor) * 100) : undefined);
  const metByDeadline = achievedISO !== null && achievedISO <= point.date;

  let footnote: string;
  if (metByDeadline) {
    footnote = achievedISO === point.date
      ? '✓ Projected to be met right on this date'
      : `✓ Projected to be met ${roughDuration(achievedISO!, point.date)} early, on ${formatLong(achievedISO!)}`;
  } else if (achievedISO) {
    footnote = `Projected to actually reach this ${roughDuration(point.date, achievedISO)} later, on ${formatLong(achievedISO)}`;
  } else {
    footnote = 'Not projected to be met within this range';
  }

  return {
    title: goal.name,
    sections: [{ heading: 'Projected on your deadline', sub: formatLong(point.date), rows: portfolioRows(point, currency, pct) }],
    footnote,
  };
}

/**
 * A goal's ACHIEVED flag (green line, at the date the projection actually
 * crosses the target): the portfolio at that point — Goal is always 100%,
 * by definition of the line's position — plus, when a deadline is set, how
 * that compares to it. The two things someone hovering "when will this
 * really happen" wants to know.
 */
export function buildAchievedPanel(
  goal: GoalDto,
  point: HistoryPointDto,
  currency: string,
  formatLong: (iso: string) => string,
): FlagPanel {
  let footnote: string | undefined;
  if (goal.targetDate) {
    if (point.date === goal.targetDate) {
      footnote = `✓ Right on your ${formatLong(goal.targetDate)} deadline`;
    } else if (point.date < goal.targetDate) {
      footnote = `✓ ${roughDuration(point.date, goal.targetDate)} ahead of your ${formatLong(goal.targetDate)} deadline`;
    } else {
      footnote = `${roughDuration(goal.targetDate, point.date)} after your ${formatLong(goal.targetDate)} deadline`;
    }
  }
  return {
    title: goal.name,
    sections: [{ heading: 'Projected to be achieved', sub: formatLong(point.date), rows: portfolioRows(point, currency, 100) }],
    footnote,
  };
}
