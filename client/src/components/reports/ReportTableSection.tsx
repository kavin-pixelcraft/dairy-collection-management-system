import {
  Droplets,
  FileSpreadsheet,
  IndianRupee,
  Receipt,
  Scale,
  Users,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type {
  CowVsBuffaloReportResponse,
  FarmerWiseCollectionReportResponse,
  MilkQualityReportResponse,
  PaymentReportResponse,
  PendingPaymentReportResponse,
  PeriodCollectionReportResponse,
  ReportType,
} from '../../types/api';
import {
  formatBasisPointsPercent,
  formatLitresFromCentilitres,
  formatMonthLabel,
  formatPercentFromTenths,
  formatRupeesFromPaise,
  formatShortDate,
} from '../../utils/format';
import { Badge } from '../ui/Badge';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

interface ReportTableSectionProps {
  reportType: ReportType;
  dailyData: PeriodCollectionReportResponse | null;
  monthlyData: PeriodCollectionReportResponse | null;
  farmerData: FarmerWiseCollectionReportResponse | null;
  comparisonData: CowVsBuffaloReportResponse | null;
  qualityData: MilkQualityReportResponse | null;
  paymentData: PaymentReportResponse | null;
  pendingData: PendingPaymentReportResponse | null;
}

function SummaryTile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1.5 text-lg font-semibold text-slate-900 tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-slate-500">{sub}</p>}
    </Card>
  );
}

export function ReportTableSection({
  reportType,
  dailyData,
  monthlyData,
  farmerData,
  comparisonData,
  qualityData,
  paymentData,
  pendingData,
}: ReportTableSectionProps) {
  switch (reportType) {
    case 'daily-collections':
    case 'monthly-collections': {
      const data = reportType === 'daily-collections' ? dailyData : monthlyData;
      if (!data) return null;
      const isDaily = reportType === 'daily-collections';

      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile
              label={isDaily ? 'Active Days' : 'Active Months'}
              value={String(data.summary.totalPeriods)}
              sub={`${data.summary.totalEntries} recorded entries`}
            />
            <SummaryTile
              label="Total Volume"
              value={formatLitresFromCentilitres(data.summary.totalCentilitres)}
              sub={`Morning: ${formatLitresFromCentilitres(data.summary.morningCentilitres)} · Evening: ${formatLitresFromCentilitres(data.summary.eveningCentilitres)}`}
            />
            <SummaryTile
              label="Cow / Buffalo Split"
              value={`${formatLitresFromCentilitres(data.summary.cowCentilitres)} / ${formatLitresFromCentilitres(data.summary.buffaloCentilitres)}`}
            />
            <SummaryTile
              label="Total Procurement Value"
              value={formatRupeesFromPaise(data.summary.totalAmountPaise)}
            />
          </div>

          <Card>
            <CardHeader
              title={isDaily ? 'Daily Collection Breakdown' : 'Monthly Collection Breakdown'}
              subtitle="Recorded collections aggregated in integer centilitres and paise"
              action={<Droplets className="h-4 w-4 text-slate-400" />}
            />
            {data.rows.length === 0 ? (
              <EmptyState
                icon={FileSpreadsheet}
                title="No collection records found"
                description="Try widening the date range or selecting All milk types."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">{isDaily ? 'Date' : 'Month'}</th>
                      <th className="px-5 py-3 text-right">Entries</th>
                      <th className="px-5 py-3 text-right">Morning</th>
                      <th className="px-5 py-3 text-right">Evening</th>
                      <th className="px-5 py-3 text-right">Cow</th>
                      <th className="px-5 py-3 text-right">Buffalo</th>
                      <th className="px-5 py-3 text-right">Total</th>
                      <th className="px-5 py-3 text-right">Avg Rate/L</th>
                      <th className="px-5 py-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.rows.map((r) => (
                      <tr key={r.period} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 font-medium text-navy-800 tabular-nums">
                          {isDaily ? formatShortDate(r.period) : formatMonthLabel(r.period)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{r.entryCount}</td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(r.morningCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(r.eveningCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(r.cowCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(r.buffaloCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatLitresFromCentilitres(r.totalCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right text-slate-600 tabular-nums">
                          {formatRupeesFromPaise(r.avgRatePaise)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-navy-800 tabular-nums">
                          {formatRupeesFromPaise(r.totalAmountPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      );
    }

    case 'farmer-wise-collections': {
      if (!farmerData) return null;
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile label="Contributing Farmers" value={String(farmerData.summary.totalFarmers)} />
            <SummaryTile label="Recorded Entries" value={String(farmerData.summary.totalEntries)} />
            <SummaryTile
              label="Total Volume"
              value={formatLitresFromCentilitres(farmerData.summary.totalCentilitres)}
            />
            <SummaryTile
              label="Total Earned"
              value={formatRupeesFromPaise(farmerData.summary.totalAmountPaise)}
            />
          </div>

          <Card>
            <CardHeader
              title="Farmer-wise Collection Summary"
              subtitle="Ranked by total procurement litres with weighted Fat/SNF quality averages"
              action={<Users className="h-4 w-4 text-slate-400" />}
            />
            {farmerData.rows.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No farmer collection records"
                description="Adjust filters to inspect supplier deliveries."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Farmer</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Entries</th>
                      <th className="px-5 py-3 text-right">Cow</th>
                      <th className="px-5 py-3 text-right">Buffalo</th>
                      <th className="px-5 py-3 text-right">Total Vol.</th>
                      <th className="px-5 py-3 text-right">W. Fat / SNF</th>
                      <th className="px-5 py-3 text-right">Avg Rate</th>
                      <th className="px-5 py-3 text-right">Earned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {farmerData.rows.map((r) => (
                      <tr key={r.farmerId} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <Link
                            to={`/farmers/${r.farmerId}`}
                            className="font-medium text-navy-800 hover:underline"
                          >
                            {r.farmerName}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {r.farmerCode} · {r.villageOrAddress}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={r.status === 'active' ? 'green' : 'neutral'}>
                            {r.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{r.entryCount}</td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(r.cowCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(r.buffaloCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatLitresFromCentilitres(r.totalCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatPercentFromTenths(r.weightedFatTenths)} /{' '}
                          {formatPercentFromTenths(r.weightedSnfTenths)}
                        </td>
                        <td className="px-5 py-3 text-right text-slate-600 tabular-nums">
                          {formatRupeesFromPaise(r.avgRatePaise)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-navy-800 tabular-nums">
                          {formatRupeesFromPaise(r.totalAmountPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      );
    }

    case 'cow-vs-buffalo': {
      if (!comparisonData) return null;
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <SummaryTile
              label="Total Entries"
              value={String(comparisonData.summary.totalEntries)}
            />
            <SummaryTile
              label="Combined Volume"
              value={formatLitresFromCentilitres(comparisonData.summary.totalCentilitres)}
            />
            <SummaryTile
              label="Combined Value"
              value={formatRupeesFromPaise(comparisonData.summary.totalAmountPaise)}
            />
          </div>

          <Card>
            <CardHeader
              title="Cow vs. Buffalo Procurement Comparison"
              subtitle="Share ratios computed strictly in integer basis points and half-up weighted quality"
              action={<Scale className="h-4 w-4 text-slate-400" />}
            />
            {comparisonData.summary.totalEntries === 0 ? (
              <EmptyState
                icon={Scale}
                title="No Cow or Buffalo deliveries found"
                description="Adjust the date range to compare milk procurement types."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Milk Type</th>
                      <th className="px-5 py-3 text-right">Entries</th>
                      <th className="px-5 py-3 text-right">Volume</th>
                      <th className="px-5 py-3 text-right">Vol. Share</th>
                      <th className="px-5 py-3 text-right">W. Fat / SNF</th>
                      <th className="px-5 py-3 text-right">Avg Rate/L</th>
                      <th className="px-5 py-3 text-right">Total Value</th>
                      <th className="px-5 py-3 text-right">Value Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparisonData.comparison.map((row) => (
                      <tr key={row.milkType} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <Badge variant={row.milkType === 'buffalo' ? 'green' : 'navy'}>
                            {row.milkType === 'buffalo' ? 'Buffalo' : 'Cow'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{row.entryCount}</td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatLitresFromCentilitres(row.totalCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatBasisPointsPercent(row.volumeShareBasisPoints)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatPercentFromTenths(row.avgFatTenths)} /{' '}
                          {formatPercentFromTenths(row.avgSnfTenths)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatRupeesFromPaise(row.avgRatePaise)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-navy-800 tabular-nums">
                          {formatRupeesFromPaise(row.totalAmountPaise)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatBasisPointsPercent(row.amountShareBasisPoints)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      );
    }

    case 'milk-quality': {
      if (!qualityData) return null;
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile
              label="Sampled Entries"
              value={String(qualityData.overall.entryCount)}
              sub={formatLitresFromCentilitres(qualityData.overall.totalCentilitres)}
            />
            <SummaryTile
              label="Weighted Avg Fat"
              value={formatPercentFromTenths(qualityData.overall.avgFatTenths)}
              sub={`Range: ${formatPercentFromTenths(qualityData.overall.minFatTenths)} – ${formatPercentFromTenths(qualityData.overall.maxFatTenths)}`}
            />
            <SummaryTile
              label="Weighted Avg SNF"
              value={formatPercentFromTenths(qualityData.overall.avgSnfTenths)}
              sub={`Range: ${formatPercentFromTenths(qualityData.overall.minSnfTenths)} – ${formatPercentFromTenths(qualityData.overall.maxSnfTenths)}`}
            />
            <SummaryTile
              label="Milk Types Evaluated"
              value={String(qualityData.byMilkType.length)}
            />
          </div>

          <Card>
            <CardHeader
              title="Daily Quality Metrics (Fat % & SNF %)"
              subtitle="Min, Max, and Volume-weighted Avg Fat/SNF tenths by date and milk type"
              action={<Droplets className="h-4 w-4 text-slate-400" />}
            />
            {qualityData.dailyTrend.length === 0 ? (
              <EmptyState
                icon={Droplets}
                title="No milk quality readings found"
                description="Record collections within the selected date range to inspect quality trends."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Milk Type</th>
                      <th className="px-5 py-3 text-right">Entries</th>
                      <th className="px-5 py-3 text-right">Volume</th>
                      <th className="px-5 py-3 text-right">Avg Fat</th>
                      <th className="px-5 py-3 text-right">Fat Min–Max</th>
                      <th className="px-5 py-3 text-right">Avg SNF</th>
                      <th className="px-5 py-3 text-right">SNF Min–Max</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {qualityData.dailyTrend.map((q) => (
                      <tr key={`${q.date}-${q.milkType}`} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 font-medium text-navy-800 tabular-nums">
                          {formatShortDate(q.date)}
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={q.milkType === 'buffalo' ? 'green' : 'navy'}>
                            {q.milkType === 'buffalo' ? 'Buffalo' : 'Cow'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{q.entryCount}</td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatLitresFromCentilitres(q.totalCentilitres)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatPercentFromTenths(q.avgFatTenths)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatPercentFromTenths(q.minFatTenths)} –{' '}
                          {formatPercentFromTenths(q.maxFatTenths)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatPercentFromTenths(q.avgSnfTenths)}
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600 tabular-nums">
                          {formatPercentFromTenths(q.minSnfTenths)} –{' '}
                          {formatPercentFromTenths(q.maxSnfTenths)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      );
    }

    case 'payments': {
      if (!paymentData) return null;
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile
              label="Completed Payouts"
              value={formatRupeesFromPaise(paymentData.summary.completedAmountPaise)}
              sub={`${paymentData.summary.completedCount} vouchers`}
            />
            <SummaryTile
              label="Cash Completed"
              value={formatRupeesFromPaise(paymentData.summary.cashCompletedPaise)}
            />
            <SummaryTile
              label="Bank Transfer Completed"
              value={formatRupeesFromPaise(paymentData.summary.bankTransferCompletedPaise)}
            />
            <SummaryTile
              label="Reversed Amount"
              value={formatRupeesFromPaise(paymentData.summary.reversedAmountPaise)}
              sub={`${paymentData.summary.reversedCount} reversed vouchers`}
            />
          </div>

          <Card>
            <CardHeader
              title="Payment Voucher Report"
              subtitle="Completed and reversed settlements filtered by date, method, and status"
              action={<Receipt className="h-4 w-4 text-slate-400" />}
            />
            {paymentData.rows.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="No payments match current filters"
                description="Try adjusting the date range, payment method, or status filter."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Payment #</th>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Farmer</th>
                      <th className="px-5 py-3">Method &amp; Ref</th>
                      <th className="px-5 py-3 text-right">Amount</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Notes / Reversal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paymentData.rows.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 font-medium text-navy-800 tabular-nums">
                          {p.paymentNumber}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                          {formatShortDate(p.paymentDate)}
                        </td>
                        <td className="px-5 py-3">
                          <Link
                            to={`/farmers/${p.farmerId}`}
                            className="font-medium text-slate-900 hover:underline"
                          >
                            {p.farmerName}
                          </Link>
                          <p className="text-xs text-slate-500">{p.farmerCode}</p>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-700">
                          <span>{p.method === 'bank_transfer' ? 'Bank Transfer' : 'Cash'}</span>
                          {p.referenceNumber && (
                            <p className="text-slate-500">{p.referenceNumber}</p>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {formatRupeesFromPaise(p.amountPaise)}
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={p.status === 'completed' ? 'green' : 'red'}>
                            {p.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600">
                          {p.reversalReason ?? p.notes ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      );
    }

    case 'pending-payments': {
      if (!pendingData) return null;
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile
              label="Farmers Listed"
              value={String(pendingData.summary.farmersCount)}
              sub={`${pendingData.summary.farmersWithDuesCount} with pending dues`}
            />
            <SummaryTile
              label="Total Earned"
              value={formatRupeesFromPaise(pendingData.summary.totalEarnedPaise)}
            />
            <SummaryTile
              label="Total Settled"
              value={formatRupeesFromPaise(pendingData.summary.totalPaidPaise)}
            />
            <SummaryTile
              label="Total Pending Due"
              value={formatRupeesFromPaise(pendingData.summary.totalPendingPaise)}
            />
          </div>

          <Card>
            <CardHeader
              title="Pending Payment Balances"
              subtitle="Outstanding farmer balances calculated strictly in integer paise"
              action={<Wallet className="h-4 w-4 text-slate-400" />}
            />
            {pendingData.rows.length === 0 ? (
              <EmptyState
                icon={IndianRupee}
                title="No pending farmer balances"
                description="All matching farmers are currently settled, or adjust the Pending Only filter."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Farmer</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Earned</th>
                      <th className="px-5 py-3 text-right">Paid</th>
                      <th className="px-5 py-3 text-right">Pending Due</th>
                      <th className="px-5 py-3 text-right">Payouts</th>
                      <th className="px-5 py-3">Last Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingData.rows.map((r) => (
                      <tr key={r.farmerId} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <Link
                            to={`/farmers/${r.farmerId}`}
                            className="font-medium text-navy-800 hover:underline"
                          >
                            {r.farmerName}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {r.farmerCode} · {r.villageOrAddress}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={r.status === 'active' ? 'green' : 'neutral'}>
                            {r.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatRupeesFromPaise(r.totalEarnedPaise)}
                        </td>
                        <td className="px-5 py-3 text-right text-dairy-700 tabular-nums">
                          {formatRupeesFromPaise(r.totalPaidPaise)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          <span
                            className={
                              r.pendingBalancePaise > 0 ? 'text-amber-700' : 'text-slate-600'
                            }
                          >
                            {formatRupeesFromPaise(r.pendingBalancePaise)}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {r.completedPaymentsCount}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-500 tabular-nums">
                          {r.lastPaymentDate ? formatShortDate(r.lastPaymentDate) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      );
    }
  }
}
