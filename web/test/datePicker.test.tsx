import { useState, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from '../src/components/DatePicker.js';
import { mockFetch, renderWithProviders, typeDate } from './helpers.js';

function setup(props: Partial<ComponentProps<typeof DatePicker>> & { onChange: (v: string) => void }) {
  mockFetch([]); // useDateFormat() reads useMe(); no user signed in here — falls back to the US default.
  return renderWithProviders(<DatePicker value="" aria-label="Pick a date" {...props} />);
}

/** A properly controlled instance (value/onChange round-tripped through
 *  state, as every real call site does) — needed for the typing test, since
 *  the field only settles on a final value across the several onChange calls
 *  a multi-digit year produces if its `value` prop actually updates between
 *  them, same as in the real app. */
function ControlledDatePicker(props: { onSettle: (v: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <DatePicker
      value={value}
      aria-label="Pick a date"
      onChange={(v) => { setValue(v); props.onSettle(v); }}
    />
  );
}

describe('DatePicker', () => {
  it('shows the given value in its Month/Day/Year sections', () => {
    setup({ value: '2026-07-15', onChange: vi.fn() });
    const group = screen.getByRole('group');
    expect(within(group).getByRole('spinbutton', { name: 'Month' })).toHaveTextContent('07');
    expect(within(group).getByRole('spinbutton', { name: 'Day' })).toHaveTextContent('15');
    expect(within(group).getByRole('spinbutton', { name: 'Year' })).toHaveTextContent('2026');
  });

  it('emits an ISO date once typed into the Month/Day/Year sections', async () => {
    const onSettle = vi.fn();
    mockFetch([]);
    renderWithProviders(<ControlledDatePicker onSettle={onSettle} />);
    const user = userEvent.setup();
    const group = screen.getByRole('group');
    await typeDate(user, group, '2026-07-01');
    expect(onSettle).toHaveBeenLastCalledWith('2026-07-01');
  });

  it('opens a calendar and emits the ISO date for the clicked day', async () => {
    const onChange = vi.fn();
    setup({ value: '2026-07-15', onChange });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /choose date/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('July 2026')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('gridcell', { name: '1' }));
    expect(onChange).toHaveBeenCalledWith('2026-07-01');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); // closes on select
  });

  it('pages to the next month via the header arrow', async () => {
    setup({ value: '2026-07-15', onChange: vi.fn() });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /choose date/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /next month/i }));
    expect(within(dialog).getByText('August 2026')).toBeInTheDocument();
  });

  it('jumps to a distant year via the year view without month-by-month paging', async () => {
    const onChange = vi.fn();
    setup({ value: '2026-07-15', onChange });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /choose date/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /switch to year view/i }));
    await user.click(within(dialog).getByRole('radio', { name: '1998' }));
    expect(within(dialog).getByText('July 1998')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('gridcell', { name: '10' }));
    expect(onChange).toHaveBeenCalledWith('1998-07-10');
  });

  it('disables days outside the min/max range', async () => {
    setup({ value: '2026-07-15', min: '2026-07-10', max: '2026-07-20', onChange: vi.fn() });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /choose date/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('gridcell', { name: '5' })).toBeDisabled();
    expect(within(dialog).getByRole('gridcell', { name: '15' })).toBeEnabled();
  });

  it('clears the value via the field\'s clear button', async () => {
    const onChange = vi.fn();
    setup({ value: '2026-07-15', onChange });
    const user = userEvent.setup();
    await user.click(screen.getByTitle('Clear'));
    expect(onChange).toHaveBeenCalledWith('');
  });
});
