import {
  createContext, useCallback, useContext, useMemo, useState, type ReactNode,
} from 'react';
import type { HistoryRange } from '@api';

/**
 * Shared "view mode" state, read by every page so they always agree:
 *  - `asOf` (YYYY-MM-DD): in live/historical mode a past date — the portfolio
 *    reads as it stood at the end of that day (read-only). In prediction mode
 *    it's a future date scrubbed along the projected line.
 *  - `predicting`: prediction mode is on — pages project the portfolio
 *    forward instead of reading its current values.
 *  - `range`: the history range driving the live graph and, while predicting,
 *    the projection's forward horizon. Shared so a holding's projected value
 *    (Assets/Liabilities pages) always agrees with the dashboard's.
 * All three survive navigation (sessionStorage) and are left via the floating
 * reset button in the Layout / the dashboard's prediction toggle.
 */
interface HistoricalViewState {
  asOf: string | null;
  setAsOf: (date: string | null) => void;
  predicting: boolean;
  setPredicting: (predicting: boolean) => void;
  range: HistoryRange;
  setRange: (range: HistoryRange) => void;
}

const ASOF_KEY = 'concise.historicalAsOf';
const PREDICTING_KEY = 'concise.predicting';
const RANGE_KEY = 'concise.viewRange';
const VALID_RANGES: HistoryRange[] = ['1M', '3M', '6M', 'YTD', '1Y', '5Y', '10Y', '20Y', 'ALL'];
const DEFAULT_RANGE: HistoryRange = '6M';

const HistoricalViewContext = createContext<HistoricalViewState>({
  asOf: null,
  setAsOf: () => {},
  predicting: false,
  setPredicting: () => {},
  range: DEFAULT_RANGE,
  setRange: () => {},
});

function readStoredRange(): HistoryRange {
  const stored = sessionStorage.getItem(RANGE_KEY);
  return (VALID_RANGES as string[]).includes(stored ?? '') ? (stored as HistoryRange) : DEFAULT_RANGE;
}

export function HistoricalViewProvider({ children }: { children: ReactNode }) {
  const [asOf, setAsOfState] = useState<string | null>(
    () => sessionStorage.getItem(ASOF_KEY),
  );
  const [predicting, setPredictingState] = useState<boolean>(
    () => sessionStorage.getItem(PREDICTING_KEY) === '1',
  );
  const [range, setRangeState] = useState<HistoryRange>(readStoredRange);

  const setAsOf = useCallback((date: string | null) => {
    setAsOfState(date);
    if (date) sessionStorage.setItem(ASOF_KEY, date);
    else sessionStorage.removeItem(ASOF_KEY);
  }, []);

  const setRange = useCallback((next: HistoryRange) => {
    setRangeState(next);
    sessionStorage.setItem(RANGE_KEY, next);
  }, []);

  // Entering prediction: ALL has no bounded future, so fall back to 1Y.
  // Leaving prediction: a future "view as" date means nothing once the mode
  // that reinterprets it as a projection target is gone — clear it, rather
  // than let it silently be re-read elsewhere as a (nonsensical) historical
  // date (a live/historical asOf is always a past date; see HoldingsPage).
  const setPredicting = useCallback((next: boolean) => {
    setPredictingState(next);
    sessionStorage.setItem(PREDICTING_KEY, next ? '1' : '0');
    if (next) {
      setRangeState((r) => {
        if (r !== 'ALL') return r;
        sessionStorage.setItem(RANGE_KEY, '1Y');
        return '1Y';
      });
    } else {
      const today = new Date().toISOString().slice(0, 10);
      setAsOfState((current) => {
        if (!current || current <= today) return current;
        sessionStorage.removeItem(ASOF_KEY);
        return null;
      });
    }
  }, []);

  const value = useMemo(
    () => ({ asOf, setAsOf, predicting, setPredicting, range, setRange }),
    [asOf, setAsOf, predicting, setPredicting, range, setRange],
  );
  return (
    <HistoricalViewContext.Provider value={value}>{children}</HistoricalViewContext.Provider>
  );
}

export function useHistoricalView(): HistoricalViewState {
  return useContext(HistoricalViewContext);
}
