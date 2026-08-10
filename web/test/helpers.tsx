import type { ReactElement } from 'react';
import { render, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import type { UserEvent } from '@testing-library/user-event';
import { vi } from 'vitest';
import { muiTheme } from '../src/lib/muiTheme.js';

export function renderWithProviders(ui: ReactElement, { route = '/' } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={muiTheme}>
        <LocalizationProvider dateAdapter={AdapterDayjs}>
          <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
        </LocalizationProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/**
 * Types an ISO (YYYY-MM-DD) date into an MUI DatePicker field, given any
 * element inside it (e.g. the hidden input `getByLabelText` resolves to).
 * Fills the Month/Day/Year sections in turn — the order matches the default
 * US (MM/DD/YYYY) display format the test fixtures use (none override
 * `dateFormat`), which is what a plain `fireEvent.change` can no longer do
 * now the field is MUI's sectioned/accessible date input, not a bare
 * `<input type="text">`.
 */
export async function typeDate(user: UserEvent, element: HTMLElement, iso: string) {
  const group = element.closest('[role="group"]') as HTMLElement;
  const [y, m, d] = iso.split('-');
  await user.click(within(group).getByRole('spinbutton', { name: 'Month' }));
  await user.keyboard(m!);
  await user.click(within(group).getByRole('spinbutton', { name: 'Day' }));
  await user.keyboard(d!);
  await user.click(within(group).getByRole('spinbutton', { name: 'Year' }));
  await user.keyboard(y!);
}

export type FetchRoute = [pattern: RegExp, response: unknown, status?: number];

/** Stub global fetch with URL-pattern routes; unmatched requests 404. */
export function mockFetch(routes: FetchRoute[]) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    for (const [pattern, response, status = 200] of routes) {
      if (pattern.test(url)) {
        return new Response(JSON.stringify(response), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  }));
  return calls;
}
