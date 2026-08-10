import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App.js';
import { mockFetch, renderWithProviders } from './helpers.js';

const demoUser = { id: 1, username: 'demo', displayName: 'Demo User', currency: 'USD', birthYear: null };

const summary = {
  assetsMinor: 50_000_00,
  liabilitiesMinor: 20_000_00,
  netWorthMinor: 30_000_00,
  currency: 'USD',
  assetsByCategory: [{ category: 'cash', totalMinor: 50_000_00, count: 1 }],
  liabilitiesByCategory: [],
};

const history = {
  range: '6M',
  trendWindow: 91,
  points: [
    { date: '2026-05-01', assetsMinor: 48_000_00, liabilitiesMinor: 21_000_00, netWorthMinor: 27_000_00, trendMinor: 27_500_00 },
    { date: '2026-06-01', assetsMinor: 50_000_00, liabilitiesMinor: 20_000_00, netWorthMinor: 30_000_00, trendMinor: 28_500_00 },
  ],
};

const STORAGE_KEY = 'concise.historicalAsOf';

describe('view-as mode', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('enters the mode from the graph X-axis scrubber and requests as-of data', async () => {
    const calls = mockFetch([
      [/\/api\/auth\/me/, { user: demoUser }],
      [/\/api\/dashboard\/changes/, { range: '6M', assetsChangePct: null, liabilitiesChangePct: null, netWorthChangePct: null }],
      [/\/api\/dashboard\/summary/, summary],
      [/\/api\/dashboard\/history/, history],
    ]);
    renderWithProviders(<App />, { route: '/' });

    const scrubber = await screen.findByRole('slider', { name: /view as date/i });
    fireEvent.change(scrubber, { target: { value: '0' } });

    // floating reset button + red accent appear, summary refetches as-of
    expect(await screen.findByRole('button', { name: /exit view as/i }))
      .toHaveTextContent('05/01/2026');
    await waitFor(() => {
      expect(calls.some((c) => c.url.includes('/api/dashboard/summary?asOf=2026-05-01'))).toBe(true);
    });
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe('2026-05-01');
  });

  it('persists across page changes and the holdings page becomes read-only', async () => {
    const calls = mockFetch([
      [/\/api\/auth\/me/, { user: demoUser }],
      [/\/api\/dashboard\/changes/, { range: '6M', assetsChangePct: null, liabilitiesChangePct: null, netWorthChangePct: null }],
      [/\/api\/dashboard\/summary/, summary],
      [/\/api\/dashboard\/history/, history],
      [/\/api\/assets/, []],
    ]);
    renderWithProviders(<App />, { route: '/' });

    const scrubber = await screen.findByRole('slider', { name: /view as date/i });
    fireEvent.change(scrubber, { target: { value: '0' } });
    await screen.findByRole('button', { name: /exit view as/i });

    // navigate to the assets page through the app nav — the mode survives
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('link', { name: /assets/i })[0]!);

    expect(await screen.findByText(/viewing as of 05\/01\/2026/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /exit view as/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add asset/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(calls.some((c) => c.url.includes('/api/assets?asOf=2026-05-01'))).toBe(true);
    });
  });

  it('the floating reset button restores the live view from any page', async () => {
    sessionStorage.setItem(STORAGE_KEY, '2026-05-01');
    const calls = mockFetch([
      [/\/api\/auth\/me/, { user: demoUser }],
      [/\/api\/assets/, []],
    ]);
    renderWithProviders(<App />, { route: '/assets' });

    const reset = await screen.findByRole('button', { name: /exit view as/i });
    const user = userEvent.setup();
    await user.click(reset);

    expect(screen.queryByRole('button', { name: /exit view as/i })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /add asset/i })).toBeInTheDocument();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'GET' && /\/api\/assets$/.test(c.url))).toBe(true);
    });
  });
});

// BUG-002: prediction mode used to be component-local state on each page, so
// it was lost on navigation and the holdings pages had no way to request
// projected values at all.
describe('prediction mode', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  const prediction = {
    range: '6M',
    today: '2026-06-01',
    points: [
      { date: '2026-05-20', assetsMinor: 49_000_00, liabilitiesMinor: 20_500_00, netWorthMinor: 28_500_00, trendMinor: 28_500_00 },
      { date: '2026-06-01', assetsMinor: 50_000_00, liabilitiesMinor: 20_000_00, netWorthMinor: 30_000_00, trendMinor: 30_000_00 },
      { date: '2026-12-01', assetsMinor: 56_000_00, liabilitiesMinor: 18_000_00, netWorthMinor: 38_000_00, trendMinor: 38_000_00 },
    ],
  };
  const projectedSummary = {
    assetsMinor: 56_000_00, liabilitiesMinor: 18_000_00, netWorthMinor: 38_000_00, currency: 'USD',
    assetsByCategory: [], liabilitiesByCategory: [],
  };
  const projectedChanges = { range: '6M', assetsChangePct: 12, liabilitiesChangePct: -10, netWorthChangePct: 26.7 };
  const liveChanges = { range: '6M', assetsChangePct: null, liabilitiesChangePct: null, netWorthChangePct: null };

  it('survives navigation to Assets, which shows projected values instead of live ones', async () => {
    const calls = mockFetch([
      [/\/api\/auth\/me/, { user: demoUser }],
      [/\/api\/dashboard\/summary\?.*predict=1/, projectedSummary],
      [/\/api\/dashboard\/changes\?.*predict=1/, projectedChanges],
      [/\/api\/dashboard\/changes/, liveChanges],
      [/\/api\/dashboard\/prediction/, prediction],
      [/\/api\/dashboard\/summary/, summary],
      [/\/api\/dashboard\/history/, history],
      [/\/api\/assets\?predict=1/, [{
        id: 1, category: 'cash', name: 'Checking', notes: null, metal: null, valuationMode: 'manual',
        marketSymbol: null, quantity: null, currentValueMinor: 5_500_00,
        lastValuedAt: '2026-06-11T12:00:00.000Z', createdAt: '2024-06-11T12:00:00.000Z',
      }]],
    ]);
    renderWithProviders(<App />, { route: '/' });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /prediction mode/i }));
    await waitFor(() => {
      expect(calls.some((c) => /\/api\/dashboard\/prediction\?range=/.test(c.url))).toBe(true);
    });

    await user.click(screen.getAllByRole('link', { name: /assets/i })[0]!);

    // Prediction mode is still on: the list requests + shows the projected
    // value (5,500.00), not the live one, and the page is read-only with a
    // projection banner (never a misleading "viewing as of" label).
    expect((await screen.findAllByText(/5,?500\.00/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/projected forward/i)).toBeInTheDocument();
    expect(screen.queryByText(/viewing as of/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add asset/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(calls.some((c) => /\/api\/assets\?predict=1&range=6M/.test(c.url))).toBe(true);
    });
  });
});
