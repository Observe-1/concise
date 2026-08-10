import { useMemo } from 'react';
import { useMe } from '../api/queries.js';
import { DEFAULT_DATE_FORMAT, dayjsFormat, formatDate, formatDateLong } from '../lib/dateFormat.js';

/**
 * The signed-in user's preferred date format, plus formatters bound to it.
 * Defaults to US (MM/DD/YYYY) while `me` is still loading or signed out, so
 * every page can call this unconditionally.
 */
export function useDateFormat() {
  const { data: me } = useMe();
  const id = me?.dateFormat ?? DEFAULT_DATE_FORMAT;
  return useMemo(
    () => ({
      id,
      /** dayjs-token display format for MUI date pickers, e.g. "MM/DD/YYYY". */
      inputFormat: dayjsFormat(id),
      /** Short numeric date, e.g. "08/10/2026". */
      format: (iso: string | null | undefined) => formatDate(iso, id),
      /** Long date with a month name, e.g. "August 10, 2026". */
      formatLong: (iso: string | null | undefined) => formatDateLong(iso, id),
    }),
    [id],
  );
}
