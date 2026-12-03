import {
  Droplets,
  IndianRupee,
  Moon,
  RefreshCw,
  Sun,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchDashboardSummary } from '../api/dashboard';
import { extractApiErrorMessage } from '../api/http';
import { subscribeDashboardDataChanged } from '../utils/dashboardEvents';
import { CollectionTrendChart } from '../components/dashboard/CollectionTrendChart';
import { KpiCard } from '../components/dashboard/KpiCard';
import { MonthlyPerformanceChart } from '../components/dashboard/MonthlyPerformanceChart';
import { AppShell } from '../components/layout/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Skeleton } from '../components/ui/Skeleton';
import type { DashboardSummary } from '../types/api';
import {
  formatLitresFromCentilitres,
  formatPercentFromTenths,
  formatRupeesFromPaise,
  formatShortDate,
} from '../utils/format';

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchDashboardSummary();
      setSummary(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load dashboard metrics.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(false);

    const unsubscribe = subscribeDashboardDataChanged(() => {
      void loadSummary(true);
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadSummary(true);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      unsubscribe();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [loadSummary]);

  const currencySymbol = summary?.dairy.currencySymbol ?? '₹';

  return (
    <AppShell
      title="Dashboard"
      subtitle={
        summary
          ? `Live operational metrics as of ${formatShortDate(summary.asOfDate)}`
          : 'Real-time dairy collection and settlement overview'
      }
      dairyName={summary?.dairy.dairyName}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/collections"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-navy-800 px-3 text-xs font-medium text-white hover:bg-navy-700"
          >
            <Droplets className="h-3.5 w-3.5" />
            Record Collection
          </Link>
          <Link
            to="/farmers"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Users className="h-3.5 w-3.5" />
            Manage Farmers
          </Link>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadSummary(true)}
            isLoading={refreshing}
            disabled={loading}
          >
            {!refreshing && <RefreshCw className="h-3.5 w-3.5" />}
            Refresh
          </Button>
        </div>
      }
    >
      {error && (
        <div className="mb-6">
          <ErrorBanner message={error} onRetry={() => void loadSummary(false)} />
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Card key={idx} className="p-5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="mt-3 h-7 w-36" />
                <Skeleton className="mt-3 h-3 w-44" />
              </Card>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="mt-4 h-64 w-full" />
            </Card>
            <Card className="p-5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="mt-4 h-64 w-full" />
            </Card>
          </div>
        </div>
      ) : summary ? (
        <div className="space-y-6">
          {/* KPI Grid */}
          <section
            aria-label="Key metrics"
            className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
              summary.financials ? 'xl:grid-cols-3' : 'xl:grid-cols-4'
            }`}
          >
            <KpiCard
              label="Registered Farmers"
              value={summary.farmers.total.toLocaleString('en-IN')}
              subtext={`${summary.farmers.active.toLocaleString('en-IN')} active suppliers`}
              icon={Users}
              accent="navy"
            />
            <KpiCard
              label="Today's Total Collection"
              value={formatLitresFromCentilitres(summary.today.totalCentilitres)}
              subtext={`${summary.today.entryCount} collection ${
                summary.today.entryCount === 1 ? 'entry' : 'entries'
              } today`}
              icon={Droplets}
              accent="green"
            />
            <KpiCard
              label={`${summary.dairy.morningSessionLabel} Collection`}
              value={formatLitresFromCentilitres(summary.today.morningCentilitres)}
              subtext="Recorded today (Morning shift)"
              icon={Sun}
              accent="navy"
            />
            <KpiCard
              label={`${summary.dairy.eveningSessionLabel} Collection`}
              value={formatLitresFromCentilitres(summary.today.eveningCentilitres)}
              subtext="Recorded today (Evening shift)"
              icon={Moon}
              accent="neutral"
            />
            {summary.financials && (
              <>
                <KpiCard
                  label="Total Payable Amount"
                  value={formatRupeesFromPaise(
                    summary.financials.totalPayablePaise,
                    currencySymbol
                  )}
                  subtext={`${formatRupeesFromPaise(
                    summary.financials.totalPaidPaise,
                    currencySymbol
                  )} settled to date`}
                  icon={IndianRupee}
                  accent="green"
                />
                <KpiCard
                  label="Pending Payments"
                  value={formatRupeesFromPaise(
                    summary.financials.pendingBalancePaise,
                    currencySymbol
                  )}
                  subtext="Outstanding farmer ledger balance"
                  icon={Wallet}
                  accent={
                    summary.financials.pendingBalancePaise > 0 ? 'amber' : 'green'
                  }
                />
              </>
            )}
          </section>

          {/* Charts */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <CollectionTrendChart
              data={summary.dailyTrend}
              morningLabel={summary.dairy.morningSessionLabel}
              eveningLabel={summary.dairy.eveningSessionLabel}
            />
            <MonthlyPerformanceChart data={summary.monthlyPerformance} />
          </section>

          {/* Recent Collections Table */}
          <Card>
            <CardHeader
              title="Recent Milk Collections"
              subtitle="Latest recorded entries from the collection ledger"
            />
            {summary.recentCollections.length === 0 ? (
              <EmptyState
                icon={Droplets}
                title="No recent milk collections"
                description="Once farmers begin delivering morning or evening milk, the most recent entries will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Farmer</th>
                      <th className="px-5 py-3">Shift</th>
                      <th className="px-5 py-3">Type</th>
                      <th className="px-5 py-3 text-right">Quantity</th>
                      <th className="px-5 py-3 text-right">Fat / SNF</th>
                      <th className="px-5 py-3 text-right">Rate/L</th>
                      <th className="px-5 py-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.recentCollections.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                          {formatShortDate(item.collectionDate)}
                        </td>
                        <td className="px-5 py-3">
                          <span className="font-medium text-slate-900">
                            {item.farmerName}
                          </span>
                          <span className="ml-2 text-xs text-slate-500">
                            {item.farmerCode}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={item.session === 'morning' ? 'navy' : 'neutral'}>
                            {item.session === 'morning'
                              ? summary.dairy.morningSessionLabel
                              : summary.dairy.eveningSessionLabel}
                          </Badge>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={item.milkType === 'buffalo' ? 'green' : 'neutral'}>
                            {item.milkType === 'buffalo' ? 'Buffalo' : 'Cow'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right font-medium text-slate-900 tabular-nums">
                          {formatLitresFromCentilitres(item.quantityCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatPercentFromTenths(item.fatTenths)} /{' '}
                          {formatPercentFromTenths(item.snfTenths)}
                        </td>
                        <td className="px-5 py-3 text-right text-slate-600 tabular-nums">
                          {formatRupeesFromPaise(item.ratePerLitrePaise, currencySymbol)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-slate-900 tabular-nums">
                          {formatRupeesFromPaise(item.totalAmountPaise, currencySymbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
