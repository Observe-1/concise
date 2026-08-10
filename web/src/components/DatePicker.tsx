import { useCallback } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import { DatePicker as MuiDatePicker } from '@mui/x-date-pickers/DatePicker';
import { useDateFormat } from '../hooks/useDateFormat.js';

/**
 * Themed wrapper around MUI's X Date Pickers `DatePicker`
 * (https://mui.com/x/react-date-pickers/date-picker/), styled to match the
 * app's dark/gold palette (see lib/muiTheme.ts). Displays and parses dates in
 * the user's chosen format (Settings → Account → Date format), but keeps a
 * plain YYYY-MM-DD string as its value/onChange contract — every call site
 * is unaffected by the display format underneath.
 */

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const toDayjs = (iso?: string): Dayjs | null => (iso && ISO_RE.test(iso) ? dayjs(iso, 'YYYY-MM-DD') : null);

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Inclusive YYYY-MM-DD bounds; out-of-range days are disabled in the calendar. */
  min?: string;
  max?: string;
  required?: boolean;
  'aria-label'?: string;
}

export function DatePicker({
  id, value, onChange, min, max, required, ...rest
}: DatePickerProps) {
  const { inputFormat } = useDateFormat();

  // Only propagate complete, valid dates (or an explicit clear) up to the
  // caller — a partial in-progress keystroke (e.g. just the day typed so far)
  // is an "invalid" Dayjs, not null, and is left for the field to keep as its
  // own draft text rather than bouncing the caller's state mid-type.
  const handleChange = useCallback((next: Dayjs | null) => {
    if (next === null) {
      onChange('');
      return;
    }
    if (next.isValid()) onChange(next.format('YYYY-MM-DD'));
  }, [onChange]);

  return (
    <MuiDatePicker
      value={toDayjs(value)}
      onChange={handleChange}
      format={inputFormat}
      minDate={toDayjs(min) ?? undefined}
      maxDate={toDayjs(max) ?? undefined}
      slotProps={{
        textField: {
          id,
          required,
          fullWidth: true,
          'aria-label': rest['aria-label'],
        },
        field: { clearable: true },
        actionBar: { actions: ['clear', 'today'] },
        popper: { placement: 'bottom-start' },
      }}
    />
  );
}
