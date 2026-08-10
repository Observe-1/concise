import type { DateFormatId } from '@api';

/** Day/month/year token order for a format — drives both the short numeric
 *  rendering and whether the long form reads "10 August" or "August 10". */
type Order = 'MDY' | 'DMY' | 'YMD';

interface DateFormatSpec {
  id: DateFormatId;
  /** Shown in the Settings dropdown. */
  region: string;
  order: Order;
  separator: string;
}

const SPECS: Record<DateFormatId, DateFormatSpec> = {
  US: { id: 'US', region: 'United States', order: 'MDY', separator: '/' },
  GB: { id: 'GB', region: 'United Kingdom', order: 'DMY', separator: '/' },
  ISO: { id: 'ISO', region: 'ISO 8601', order: 'YMD', separator: '-' },
  DE: { id: 'DE', region: 'Germany', order: 'DMY', separator: '.' },
  JP: { id: 'JP', region: 'Japan', order: 'YMD', separator: '/' },
  IN: { id: 'IN', region: 'India', order: 'DMY', separator: '-' },
};

export const DEFAULT_DATE_FORMAT: DateFormatId = 'US';

const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const pad2 = (n: number) => String(n).padStart(2, '0');

function parts(iso: string): { y: number; m: number; d: number } | null {
  const s = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return { y: y!, m: m!, d: d! };
}

/** dayjs-token display format for the MUI DatePicker's text field, e.g. "MM/DD/YYYY". */
export function dayjsFormat(id: DateFormatId): string {
  const spec = SPECS[id];
  const tokens: Record<'Y' | 'M' | 'D', string> = { Y: 'YYYY', M: 'MM', D: 'DD' };
  return spec.order.split('').map((k) => tokens[k as 'Y' | 'M' | 'D']).join(spec.separator);
}

/** Short numeric date respecting the user's preferred format, e.g. "08/10/2026". */
export function formatDate(iso: string | null | undefined, id: DateFormatId = DEFAULT_DATE_FORMAT): string {
  if (!iso) return '';
  const p = parts(iso);
  if (!p) return iso;
  const spec = SPECS[id];
  const segs: Record<'Y' | 'M' | 'D', string> = { Y: String(p.y), M: pad2(p.m), D: pad2(p.d) };
  return spec.order.split('').map((k) => segs[k as 'Y' | 'M' | 'D']).join(spec.separator);
}

/** Long date with a month name, ordered to match the format's convention —
 *  "August 10, 2026" for US, "10 August 2026" everywhere else. */
export function formatDateLong(iso: string | null | undefined, id: DateFormatId = DEFAULT_DATE_FORMAT): string {
  if (!iso) return '';
  const p = parts(iso);
  if (!p) return iso;
  const month = MONTHS_LONG[p.m - 1];
  return id === 'US' ? `${month} ${p.d}, ${p.y}` : `${p.d} ${month} ${p.y}`;
}

/** Options for the Settings date-format dropdown, each with a live example. */
export const DATE_FORMAT_OPTIONS: { id: DateFormatId; label: string }[] = (
  Object.values(SPECS) as DateFormatSpec[]
).map((spec) => ({
  id: spec.id,
  label: `${spec.region} — ${formatDate('2026-12-31', spec.id)}`,
}));
