import { Download, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { listFarmersRequest } from '../api/farmers';
import { extractApiErrorMessage } from '../api/http';
import {
  downloadReportCsv,
  fetchCowVsBuffaloReport,
  fetchDailyCollectionsReport,
  fetchFarmerWiseCollectionsReport,
  fetchMilkQualityReport,
  fetchMonthlyCollectionsReport,
  fetchPaymentReport,
  fetchPendingPaymentReport,
} from '../api/reports';
import { AppShell } from '../components/layout/AppShell';
import { ReportChartPanel } from '../components/reports/ReportChartPanel';
import { ReportTableSection } from '../components/reports/ReportTableSection';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import type {
  CowVsBuffaloReportResponse,
  Farmer,
  FarmerStatus,
  FarmerWiseCollectionReportResponse,
  MilkQualityReportResponse,
  MilkType,
  PaymentMethod,
  PaymentReportResponse,
  PaymentStatus,
  PendingPaymentReportResponse,
  PeriodCollectionReportResponse,
  ReportFilterParams,
  ReportType,
} from '../types/api';

interface ReportTabDef {
  id: ReportType;
  label: string;
  group: 'collections' | 'financial';
  adminOnly?: boolean;
}

const REPORT_TABS: ReportTabDef[] = [
  { id: 'daily-collections', label: 'Daily Collection', group: 'collections' },
  { id: 'monthly-collections', label: 'Monthly Collection', group: 'collections' },
  { id: 'farmer-wise-collections', label: 'Farmer-wise', group: 'collections' },
  { id: 'cow-vs-buffalo', label: 'Cow vs. Buffalo', group: 'collections' },
  { id: 'milk-quality', label: 'Milk Quality', group: 'collections' },
  { id: 'payments', label: 'Payment Report', group: 'financial', adminOnly: true },
  { id: 'pending-payments', label: 'Pending Payments', group: 'financial', adminOnly: true },
];

function offsetUtcDaysIso(daysDelta: number): string {
  const now = new Date();
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysDelta));
  return utc.toISOString().slice(0, 10);
}

function startOfUtcMonthIso(): string {
  const now = new Date();
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return utc.toISOString().slice(0, 10);
}

export function ReportsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const visibleTabs = useMemo(
    () => REPORT_TABS.filter((tab) => !tab.adminOnly || isAdmin),
    [isAdmin]
  );

  const [activeReport, setActiveReport] = useState<ReportType>('daily-collections');

  // Shared & report-specific filters
  const [dateFrom, setDateFrom] = useState(() => offsetUtcDaysIso(-29));
  const [dateTo, setDateTo] = useState(() => offsetUtcDaysIso(0));
  const [milkType, setMilkType] = useState<'all' | MilkType>('all');
  const [farmerId, setFarmerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'all' | PaymentMethod>('all');
  const [paymentStatus, setPaymentStatus] = useState<'all' | PaymentStatus>('all');
  const [pendingSearch, setPendingSearch] = useState('');
  const debouncedPendingSearch = useDebounce(pendingSearch, 250);
  const [pendingFarmerStatus, setPendingFarmerStatus] = useState<'all' | FarmerStatus>('all');
  const [onlyPending, setOnlyPending] = useState(true);

  const [farmerOptions, setFarmerOptions] = useState<Farmer[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Per-report data state
  const [dailyData, setDailyData] = useState<PeriodCollectionReportResponse | null>(null);
  const [monthlyData, setMonthlyData] = useState<PeriodCollectionReportResponse | null>(null);
  const [farmerData, setFarmerData] = useState<FarmerWiseCollectionReportResponse | null>(null);
  const [comparisonData, setComparisonData] = useState<CowVsBuffaloReportResponse | null>(null);
  const [qualityData, setQualityData] = useState<MilkQualityReportResponse | null>(null);
  const [paymentData, setPaymentData] = useState<PaymentReportResponse | null>(null);
  const [pendingData, setPendingData] = useState<PendingPaymentReportResponse | null>(null);

  // Ensure Operator never remains on an Admin-only report tab
  useEffect(() => {
    if (!isAdmin && (activeReport === 'payments' || activeReport === 'pending-payments')) {
      setActiveReport('daily-collections');
    }
  }, [isAdmin, activeReport]);

  // Load farmers once for Farmer selector
  useEffect(() => {
    void listFarmersRequest({ limit: 50, status: 'all' })
      .then((res) => setFarmerOptions(res.items))
      .catch(() => setFarmerOptions([]));
  }, []);

  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const activeParams: ReportFilterParams = useMemo(() => {
    switch (activeReport) {
      case 'daily-collections':
      case 'monthly-collections':
      case 'milk-quality':
        return {
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
          milkType,
        };
      case 'farmer-wise-collections':
        return {
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
          milkType,
          ...(farmerId ? { farmerId } : {}),
        };
      case 'cow-vs-buffalo':
        return {
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
        };
      case 'payments':
        return {
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
          method: paymentMethod,
          status: paymentStatus,
          ...(farmerId ? { farmerId } : {}),
        };
      case 'pending-payments':
        return {
          ...(debouncedPendingSearch.trim() ? { search: debouncedPendingSearch.trim() } : {}),
          farmerStatus: pendingFarmerStatus,
          onlyPending,
        };
    }
  }, [
    activeReport,
    dateFrom,
    dateTo,
    milkType,
    farmerId,
    paymentMethod,
    paymentStatus,
    debouncedPendingSearch,
    pendingFarmerStatus,
    onlyPending,
  ]);

  const loadActiveReport = useCallback(async () => {
    if (dateRangeInvalid && activeReport !== 'pending-payments') {
      setError('Start date cannot be later than end date.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      switch (activeReport) {
        case 'daily-collections':
          setDailyData(await fetchDailyCollectionsReport(activeParams));
          break;
        case 'monthly-collections':
          setMonthlyData(await fetchMonthlyCollectionsReport(activeParams));
          break;
        case 'farmer-wise-collections':
          setFarmerData(await fetchFarmerWiseCollectionsReport(activeParams));
          break;
        case 'cow-vs-buffalo':
          setComparisonData(await fetchCowVsBuffaloReport(activeParams));
          break;
        case 'milk-quality':
          setQualityData(await fetchMilkQualityReport(activeParams));
          break;
        case 'payments':
          if (!isAdmin) return;
          setPaymentData(await fetchPaymentReport(activeParams));
          break;
        case 'pending-payments':
          if (!isAdmin) return;
          setPendingData(await fetchPendingPaymentReport(activeParams));
          break;
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load report analytics.'));
    } finally {
      setLoading(false);
    }
  }, [activeReport, activeParams, dateRangeInvalid, isAdmin]);

  useEffect(() => {
    void loadActiveReport();
  }, [loadActiveReport]);

  async function handleExportCsv() {
    if (dateRangeInvalid && activeReport !== 'pending-payments') {
      showToast('Fix the inverted date range before exporting CSV.', 'error');
      return;
    }
    setExporting(true);
    try {
      const filename = await downloadReportCsv(activeReport, activeParams);
      showToast(`Exported ${filename}`, 'success');
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to export CSV'), 'error');
    } finally {
      setExporting(false);
    }
  }

  function applyPreset(preset: '7d' | '30d' | 'month' | 'all') {
    if (preset === '7d') {
      setDateFrom(offsetUtcDaysIso(-6));
      setDateTo(offsetUtcDaysIso(0));
    } else if (preset === '30d') {
      setDateFrom(offsetUtcDaysIso(-29));
      setDateTo(offsetUtcDaysIso(0));
    } else if (preset === 'month') {
      setDateFrom(startOfUtcMonthIso());
      setDateTo(offsetUtcDaysIso(0));
    } else {
      setDateFrom('');
      setDateTo('');
    }
  }

  const showDateRange = activeReport !== 'pending-payments';
  const showMilkType =
    activeReport === 'daily-collections' ||
    activeReport === 'monthly-collections' ||
    activeReport === 'farmer-wise-collections' ||
    activeReport === 'milk-quality';
  const showFarmerSelect =
    activeReport === 'farmer-wise-collections' || activeReport === 'payments';

  const collectionTabs = visibleTabs.filter((t) => t.group === 'collections');
  const financialTabs = visibleTabs.filter((t) => t.group === 'financial');

  return (
    <AppShell
      title="Reports & Analytics"
      subtitle="Backend-aggregated procurement, milk quality, and settlement reports in integer centilitres and paise"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void loadActiveReport()}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => void handleExportCsv()}
            isLoading={exporting}
            disabled={loading || (dateRangeInvalid && showDateRange)}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>
      }
    >
      {/* Report Category Switcher */}
      <Card className="mb-6 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Collection &amp; Quality Reports
            </p>
            <div className="flex flex-wrap gap-1.5">
              {collectionTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveReport(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeReport === tab.id
                      ? 'bg-navy-800 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {financialTabs.length > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Financial &amp; Settlement (Admin Only)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {financialTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveReport(tab.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      activeReport === tab.id
                        ? 'bg-dairy-700 text-white shadow-sm'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Filters Bar */}
      <Card className="mb-6 p-4">
        <div className="flex flex-col gap-4">
          {showDateRange && (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label htmlFor="repDateFrom" className="mb-1 block text-xs font-medium text-slate-600">
                    From Date
                  </label>
                  <input
                    id="repDateFrom"
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="repDateTo" className="mb-1 block text-xs font-medium text-slate-600">
                    To Date
                  </label>
                  <input
                    id="repDateTo"
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => applyPreset('7d')}>
                  Last 7 Days
                </Button>
                <Button size="sm" variant="secondary" onClick={() => applyPreset('30d')}>
                  Last 30 Days
                </Button>
                <Button size="sm" variant="secondary" onClick={() => applyPreset('month')}>
                  This Month
                </Button>
                <Button size="sm" variant="ghost" onClick={() => applyPreset('all')}>
                  All Dates
                </Button>
              </div>
            </div>
          )}

          {/* Contextual Report Filters */}
          {(showMilkType || showFarmerSelect || activeReport === 'pending-payments') && (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
              {showMilkType && (
                <select
                  value={milkType}
                  onChange={(e) => setMilkType(e.target.value as 'all' | MilkType)}
                  aria-label="Filter by milk type"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="all">All Milk Types</option>
                  <option value="cow">Cow Milk</option>
                  <option value="buffalo">Buffalo Milk</option>
                </select>
              )}

              {showFarmerSelect && (
                <select
                  value={farmerId}
                  onChange={(e) => setFarmerId(e.target.value)}
                  aria-label="Filter by farmer"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">All Farmers</option>
                  {farmerOptions.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.farmerCode} — {f.name}
                    </option>
                  ))}
                </select>
              )}

              {activeReport === 'payments' && (
                <>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as 'all' | PaymentMethod)}
                    aria-label="Filter by payment method"
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="all">All Methods</option>
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>

                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as 'all' | PaymentStatus)}
                    aria-label="Filter by payment status"
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="all">All Statuses</option>
                    <option value="completed">Completed</option>
                    <option value="reversed">Reversed</option>
                  </select>
                </>
              )}

              {activeReport === 'pending-payments' && (
                <>
                  <div className="relative min-w-[220px] flex-1">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={pendingSearch}
                      onChange={(e) => setPendingSearch(e.target.value)}
                      placeholder="Search farmer code, name, phone, village..."
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
                    />
                  </div>
                  <select
                    value={pendingFarmerStatus}
                    onChange={(e) => setPendingFarmerStatus(e.target.value as 'all' | FarmerStatus)}
                    aria-label="Filter by supplier status"
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="all">All Suppliers</option>
                    <option value="active">Active Suppliers</option>
                    <option value="inactive">Inactive Suppliers</option>
                  </select>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={onlyPending}
                      onChange={(e) => setOnlyPending(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-navy-800"
                    />
                    Pending dues only
                  </label>
                </>
              )}
            </div>
          )}
        </div>
      </Card>

      {error && (
        <div className="mb-6">
          <ErrorBanner message={error} onRetry={() => void loadActiveReport()} />
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <Skeleton className="h-72 w-full" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : !error ? (
        <div className="space-y-6">
          <ReportChartPanel
            reportType={activeReport}
            dailyData={dailyData}
            monthlyData={monthlyData}
            farmerData={farmerData}
            comparisonData={comparisonData}
            qualityData={qualityData}
            paymentData={paymentData}
            pendingData={pendingData}
          />
          <ReportTableSection
            reportType={activeReport}
            dailyData={dailyData}
            monthlyData={monthlyData}
            farmerData={farmerData}
            comparisonData={comparisonData}
            qualityData={qualityData}
            paymentData={paymentData}
            pendingData={pendingData}
          />
        </div>
      ) : null}
    </AppShell>
  );
}
