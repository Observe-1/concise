import {
  keepPreviousData, useMutation, useQuery, useQueryClient,
} from '@tanstack/react-query';
import type {
  BackupOverviewDto, BackupRunResultDto, BackupSettingsDto, CombinedSummaryDto, CompareDto,
  DashboardChangesDto, DashboardSummaryDto, DateFormatId, DetailedHealthDto, GoalDto, HistoryDto, HistoryEntryDto,
  HistoryRange, HoldingChangeDto, HoldingCompositionDto, HoldingDetailDto, HoldingDto, HouseholdStatusDto,
  LegacySnapshotDto, PredictionDto, PropertyCountryDto,
  RecurringDto, SessionUser, SettingsDto, SymbolLookupDto, ValuationMode,
} from '@api';
import { api, ApiError } from './client.js';

export type HoldingKind = 'assets' | 'liabilities';

// ---------- auth ----------

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async (): Promise<SessionUser | null> => {
      try {
        const res = await api<{ user: SessionUser }>('/api/auth/me');
        return res.user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (creds: { username: string; password: string }) =>
      api<{ user: SessionUser }>('/api/auth/login', { method: 'POST', body: creds }),
    onSuccess: (data) => {
      qc.setQueryData(['me'], data.user);
      void qc.invalidateQueries();
    },
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { username: string; password: string; displayName?: string }) =>
      api<{ user: SessionUser }>('/api/auth/register', { method: 'POST', body: input }),
    onSuccess: (data) => {
      qc.setQueryData(['me'], data.user);
      void qc.invalidateQueries();
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    },
  });
}

// ---------- dashboard ----------

/**
 * Dashboard summary. In prediction mode (`predict` set) the server returns the
 * portfolio projected forward to the range's horizon — or to the view-as date
 * when one is pinned — so every card reflects the future rather than today.
 */
export function useSummary(asOf?: string | null, predict?: { range: HistoryRange }) {
  return useQuery({
    queryKey: ['dashboard', 'summary', asOf ?? null, predict?.range ?? null],
    queryFn: () => {
      const params: string[] = [];
      if (asOf) params.push(`asOf=${asOf}`);
      if (predict) params.push('predict=1', `range=${predict.range}`);
      const qs = params.length ? `?${params.join('&')}` : '';
      return api<DashboardSummaryDto>(`/api/dashboard/summary${qs}`);
    },
    placeholderData: keepPreviousData,
  });
}

/**
 * Portfolio total % changes over a range, for the dashboard summary cards.
 * With `predict`, the percentages become projected growth from today's live
 * totals to the projected (horizon or view-as) date.
 */
export function useDashboardChanges(
  range: HistoryRange, asOf?: string | null, predict = false, real = false,
) {
  return useQuery({
    queryKey: ['dashboard', 'changes', range, asOf ?? null, predict, real],
    queryFn: () =>
      api<DashboardChangesDto>(
        `/api/dashboard/changes?range=${range}${asOf ? `&asOf=${asOf}` : ''}${predict ? '&predict=1' : ''}${real ? '&real=1' : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
}

/** Prediction-mode series (history slice + projected future). Disabled until
 *  prediction mode is on. */
export function usePrediction(range: HistoryRange, enabled: boolean) {
  return useQuery({
    queryKey: ['dashboard', 'prediction', range],
    queryFn: () => api<PredictionDto>(`/api/dashboard/prediction?range=${range}`),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useHistory(range: HistoryRange, trendWindow?: number, real = false) {
  return useQuery({
    queryKey: ['dashboard', 'history', range, trendWindow ?? null, real],
    queryFn: () =>
      api<HistoryDto>(
        `/api/dashboard/history?range=${range}${trendWindow ? `&trendWindow=${trendWindow}` : ''}${real ? '&real=1' : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
}

/** Per-holding and totals delta between two dates (the dashboard's "Compare" mode). */
export function useCompare(from: string | null, to: string | null) {
  return useQuery({
    queryKey: ['dashboard', 'compare', from, to],
    queryFn: () => api<CompareDto>(`/api/dashboard/compare?from=${from}&to=${to}`),
    enabled: Boolean(from && to),
    placeholderData: keepPreviousData,
  });
}

// ---------- holdings (assets / liabilities) ----------

/**
 * Holdings list. In prediction mode (`predict` set) each holding's value is
 * projected forward to the range's horizon — or to the view-as date when one
 * is pinned — mirroring the dashboard summary's prediction mode.
 */
export function useHoldings(kind: HoldingKind, asOf?: string | null, predict?: { range: HistoryRange }) {
  return useQuery({
    queryKey: ['holdings', kind, asOf ?? null, predict?.range ?? null],
    queryFn: () => {
      const params: string[] = [];
      if (asOf) params.push(`asOf=${asOf}`);
      if (predict) params.push('predict=1', `range=${predict.range}`);
      const qs = params.length ? `?${params.join('&')}` : '';
      return api<HoldingDto[]>(`/api/${kind}${qs}`);
    },
    placeholderData: keepPreviousData,
  });
}

/**
 * Per-holding % change over a range (for the quick-select on holdings pages).
 * With `predict`, the percentage becomes projected growth from today's live
 * value to the projected (horizon or view-as) date — mirrors useDashboardChanges.
 */
export function useHoldingChanges(
  kind: HoldingKind, range: HistoryRange, asOf?: string | null, predict = false,
) {
  return useQuery({
    queryKey: ['holdings', kind, 'changes', range, asOf ?? null, predict],
    queryFn: () =>
      api<HoldingChangeDto[]>(
        `/api/${kind}/changes?range=${range}${asOf ? `&asOf=${asOf}` : ''}${predict ? '&predict=1' : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useHoldingDetail(kind: HoldingKind, id: number | null) {
  return useQuery({
    queryKey: ['holdings', kind, id],
    queryFn: () => api<HoldingDetailDto>(`/api/${kind}/${id}`),
    enabled: id !== null,
  });
}

/** Daily value series for one holding (detail-popup line graph). Disabled
 *  while the detail popup is in prediction mode (the prediction series is fetched
 *  instead). */
export function useHoldingHistory(
  kind: HoldingKind, id: number | null, range: HistoryRange, enabled: boolean,
) {
  return useQuery({
    queryKey: ['holdings', kind, id, 'history', range],
    queryFn: () => api<HistoryDto>(`/api/${kind}/${id}/history?range=${range}`),
    enabled: enabled && id !== null,
    placeholderData: keepPreviousData,
  });
}

/** Per-holding prediction series (detail-popup line graph in prediction mode). */
export function useHoldingPrediction(
  kind: HoldingKind, id: number | null, range: HistoryRange, enabled: boolean,
) {
  return useQuery({
    queryKey: ['holdings', kind, id, 'prediction', range],
    queryFn: () => api<PredictionDto>(`/api/${kind}/${id}/prediction?range=${range}`),
    enabled: enabled && id !== null,
    placeholderData: keepPreviousData,
  });
}

/**
 * The selected holding's share of net worth for the detail-popup pie. Tracks
 * the popup's modes: a view-as date (`asOf`) and/or prediction (`predict` with
 * the chart's `range`), so the pie matches the line graph.
 */
export function useHoldingComposition(
  kind: HoldingKind,
  id: number | null,
  opts: { asOf?: string | null; predict?: boolean; range?: HistoryRange } = {},
) {
  const { asOf = null, predict = false, range } = opts;
  return useQuery({
    queryKey: ['holdings', kind, id, 'composition', asOf, predict, range ?? null],
    queryFn: () => {
      const params: string[] = [];
      if (asOf) params.push(`asOf=${asOf}`);
      if (predict && range) params.push('predict=1', `range=${range}`);
      const qs = params.length ? `?${params.join('&')}` : '';
      return api<HoldingCompositionDto>(`/api/${kind}/${id}/composition${qs}`);
    },
    enabled: id !== null,
    placeholderData: keepPreviousData,
  });
}

function useInvalidatePortfolio() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['holdings'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['recurring'] });
  };
}

export interface HoldingInput {
  category: string;
  name: string;
  notes?: string | null;
  metal?: string | null;
  valueMinor?: number;
  valuationMode?: ValuationMode;
  marketSymbol?: string | null;
  quantity?: number | null;
  country?: string | null;
  manufactureDate?: string | null;
  asOf?: string;
  /** Optional present-day value recorded alongside a backdated historic value. */
  presentValueMinor?: number;
  /** Liabilities only: auto-creates a yearly percent interest schedule. */
  interestRatePct?: number;
  excludeFromTotals?: boolean;
}

export function useCreateHolding(kind: HoldingKind) {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: (input: HoldingInput) => api<HoldingDto>(`/api/${kind}`, { method: 'POST', body: input }),
    onSuccess: invalidate,
  });
}

export function useUpdateHolding(kind: HoldingKind) {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: ({ id, ...patch }: Partial<HoldingInput> & { id: number }) =>
      api<HoldingDto>(`/api/${kind}/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: invalidate,
  });
}

export function useDeleteHolding(kind: HoldingKind) {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/${kind}/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export function useRevalueHolding(kind: HoldingKind) {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: ({ id, valueMinor }: { id: number; valueMinor: number }) =>
      api<HoldingDto>(`/api/${kind}/${id}/valuations`, { method: 'POST', body: { valueMinor } }),
    onSuccess: invalidate,
  });
}

// ---------- recurring ----------

export function useRecurring() {
  return useQuery({
    queryKey: ['recurring'],
    queryFn: () => api<RecurringDto[]>('/api/recurring'),
  });
}

export interface RecurringInput {
  name: string;
  targetType: 'asset' | 'liability';
  targetId: number;
  /** Exactly one of amountMinor (fixed) / percent. */
  amountMinor?: number;
  percent?: number;
  cadence: string;
  nextRunOn: string;
  endDate?: string | null;
}

export function useCreateRecurring() {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: (input: RecurringInput) => api<RecurringDto>('/api/recurring', { method: 'POST', body: input }),
    onSuccess: invalidate,
  });
}

export function useUpdateRecurring() {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: ({ id, ...patch }: Partial<Omit<RecurringInput, 'targetType' | 'targetId'>> & { id: number; active?: boolean }) =>
      api<RecurringDto>(`/api/recurring/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: invalidate,
  });
}

export function useDeleteRecurring() {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/recurring/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

// ---------- goals ----------

export function useGoals() {
  return useQuery({
    queryKey: ['goals'],
    queryFn: () => api<GoalDto[]>('/api/goals'),
  });
}

export interface GoalInput {
  name: string;
  goalType?: 'net_worth' | 'liability_payoff';
  targetMinor?: number;
  liabilityId?: number;
  targetDate?: string | null;
  notes?: string | null;
  showOnPrediction?: boolean;
}

export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalInput) => api<GoalDto>('/api/goals', { method: 'POST', body: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['goals'] }),
  });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: Partial<GoalInput> & { id: number }) =>
      api<GoalDto>(`/api/goals/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['goals'] }),
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/goals/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['goals'] }),
  });
}

// ---------- household ----------

export function useHouseholdStatus() {
  return useQuery({
    queryKey: ['household', 'status'],
    queryFn: () => api<HouseholdStatusDto>('/api/household/status'),
  });
}

function useInvalidateHousehold() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['household'] });
}

export function useInviteHousehold() {
  const invalidate = useInvalidateHousehold();
  return useMutation({
    mutationFn: (username: string) =>
      api<HouseholdStatusDto>('/api/household/invite', { method: 'POST', body: { username } }),
    onSuccess: invalidate,
  });
}

export function useAcceptHousehold() {
  const invalidate = useInvalidateHousehold();
  return useMutation({
    mutationFn: (id: number) => api<HouseholdStatusDto>(`/api/household/${id}/accept`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useDeclineHousehold() {
  const invalidate = useInvalidateHousehold();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/household/${id}/decline`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useUnlinkHousehold() {
  const invalidate = useInvalidateHousehold();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/household/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export function useCombinedSummary(enabled: boolean) {
  return useQuery({
    queryKey: ['household', 'combined', 'summary'],
    queryFn: () => api<CombinedSummaryDto>('/api/household/combined/summary'),
    enabled,
  });
}

export function useCombinedHistory(range: HistoryRange, enabled: boolean) {
  return useQuery({
    queryKey: ['household', 'combined', 'history', range],
    queryFn: () => api<HistoryDto>(`/api/household/combined/history?range=${range}`),
    enabled,
    placeholderData: keepPreviousData,
  });
}

// ---------- health ----------

/** App version, sourced from the server's unauthenticated health endpoint so it
 *  always matches what's actually deployed. */
export function useAppVersion() {
  return useQuery({
    queryKey: ['health', 'detailed'],
    queryFn: () => api<DetailedHealthDto>('/api/health/detailed'),
    staleTime: Infinity,
  });
}

// ---------- settings & market ----------

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => api<SettingsDto>('/api/settings'),
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: {
      displayName?: string; currency?: string; birthYear?: number | null; dateFormat?: DateFormatId;
    }) =>
      api<SettingsDto>('/api/settings', { method: 'PATCH', body: patch }),
    onSuccess: () => {
      void qc.invalidateQueries();
    },
  });
}

/** Permanently delete all of the user's financial data (keeps the account). */
export function useDeleteAllData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (confirm: string) =>
      api<void>('/api/settings/delete-all', { method: 'POST', body: { confirm } }),
    onSuccess: () => {
      void qc.invalidateQueries();
    },
  });
}

// ---------- database backups ----------

/** Backup settings, location, and the list of existing backups. */
export function useBackupOverview() {
  return useQuery({
    queryKey: ['backup'],
    queryFn: () => api<BackupOverviewDto>('/api/backup'),
  });
}

/** Take a backup now; refreshes the overview on success. */
export function useRunBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<BackupRunResultDto>('/api/backup/run', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['backup'] });
    },
  });
}

export function useUpdateBackupSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<BackupSettingsDto>) =>
      api<BackupSettingsDto>('/api/backup/settings', { method: 'PATCH', body: patch }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['backup'] });
    },
  });
}

// ---------- historic entries ----------

export interface HistoryEntryFilter {
  side?: 'asset' | 'liability';
  holdingId?: number;
}

export function useHistoryEntries(filter: HistoryEntryFilter = {}) {
  const params = new URLSearchParams();
  if (filter.side) params.set('side', filter.side);
  if (filter.holdingId) params.set('holdingId', String(filter.holdingId));
  const qs = params.toString();
  return useQuery({
    queryKey: ['history', 'entries', filter.side ?? null, filter.holdingId ?? null],
    queryFn: () => api<HistoryEntryDto[]>(`/api/history/entries${qs ? `?${qs}` : ''}`),
  });
}

function useInvalidateHistory() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['history'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['holdings'] });
  };
}

export function useUpdateHistoryEntry() {
  const invalidate = useInvalidateHistory();
  return useMutation({
    mutationFn: ({ side, id, ...patch }: {
      side: 'asset' | 'liability'; id: number; valueMinor?: number; recordedOn?: string;
    }) => api<HistoryEntryDto>(`/api/history/entries/${side}/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: invalidate,
  });
}

export function useDeleteHistoryEntry() {
  const invalidate = useInvalidateHistory();
  return useMutation({
    mutationFn: ({ side, id }: { side: 'asset' | 'liability'; id: number }) =>
      api<void>(`/api/history/entries/${side}/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

// ---------- legacy wealth ----------

export function useLegacyWealth() {
  return useQuery({
    queryKey: ['history', 'legacy'],
    queryFn: () => api<LegacySnapshotDto[]>('/api/history/legacy'),
  });
}

export function useSetLegacyWealth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { date: string; netWorthMinor: number }) =>
      api<LegacySnapshotDto>('/api/history/legacy', { method: 'POST', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['history'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useDeleteLegacyWealth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (date: string) => api<void>(`/api/history/legacy/${date}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['history'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/** Countries selectable for the property-index valuation method. */
export function usePropertyCountries(enabled = true) {
  return useQuery({
    queryKey: ['market', 'property-countries'],
    queryFn: () => api<PropertyCountryDto[]>('/api/market/property-countries'),
    staleTime: Infinity,
    enabled,
  });
}

/** Every market instrument the provider knows (symbol autocomplete / discovery). */
export function useInstruments(enabled = true) {
  return useQuery({
    queryKey: ['market', 'instruments'],
    queryFn: () => api<SymbolLookupDto[]>('/api/market/instruments'),
    staleTime: Infinity,
    enabled,
  });
}

/** Resolve a ticker to its instrument name (asset-creation verification). */
export function useSymbolLookup() {
  return useMutation({
    mutationFn: (symbol: string) =>
      api<SymbolLookupDto>(`/api/market/lookup?symbol=${encodeURIComponent(symbol)}`),
  });
}

export function useMarketRefresh() {
  const invalidate = useInvalidatePortfolio();
  return useMutation({
    mutationFn: () => api<{ updated: number }>('/api/market/refresh', { method: 'POST' }),
    onSuccess: invalidate,
  });
}
