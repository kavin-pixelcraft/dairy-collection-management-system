import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
  centilitresToNumericLitres,
  formatMonthLabel,
  formatShortDate,
  paiseToNumericRupees,
} from '../../utils/format';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

interface ReportChartPanelProps {
  reportType: ReportType;
  dailyData: PeriodCollectionReportResponse | null;
  monthlyData: PeriodCollectionReportResponse | null;
  farmerData: FarmerWiseCollectionReportResponse | null;
  comparisonData: CowVsBuffaloReportResponse | null;
  qualityData: MilkQualityReportResponse | null;
  paymentData: PaymentReportResponse | null;
  pendingData: PendingPaymentReportResponse | null;
}

const CHART_META: Record<ReportType, { title: string; subtitle: string }> = {
  'daily-collections': {
    title: 'Daily Collection Trend',
    subtitle: 'Morning vs. Evening procurement volume in litres',
  },
  'monthly-collections': {
    title: 'Monthly Cow vs. Buffalo Volume',
    subtitle: 'Monthly procurement comparison in litres',
  },
  'farmer-wise-collections': {
    title: 'Top Farmers by Procurement Volume',
    subtitle: 'Top 10 suppliers ranked by total litres (Cow + Buffalo)',
  },
  'cow-vs-buffalo': {
    title: 'Cow vs. Buffalo Monthly Comparison',
    subtitle: 'Monthly litres trend across milk types',
  },
  'milk-quality': {
    title: 'Milk Quality Trend (Fat % & SNF %)',
    subtitle: 'Volume-weighted daily Fat and SNF percentage progression',
  },
  payments: {
    title: 'Daily Payout Trend (Completed vs. Reversed)',
    subtitle: 'Settlement disbursements and reversals in INR',
  },
  'pending-payments': {
    title: 'Settled vs. Pending Dues (Top 10 Farmers)',
    subtitle: 'Comparison of completed payouts vs. outstanding pending balance in INR',
  },
};

export function ReportChartPanel(props: ReportChartPanelProps) {
  const {
    reportType,
    dailyData,
    monthlyData,
    farmerData,
    comparisonData,
    qualityData,
    paymentData,
    pendingData,
  } = props;

  const meta = CHART_META[reportType];

  function renderChartBody() {
    switch (reportType) {
      case 'daily-collections': {
        const rows = (dailyData?.rows ?? []).map((r) => ({
          label: formatShortDate(r.period),
          morning: centilitresToNumericLitres(r.morningCentilitres),
          evening: centilitresToNumericLitres(r.eveningCentilitres),
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} unit=" L" />
              <Tooltip formatter={(value: number) => [`${value.toFixed(2)} L`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="morning" name="Morning" stackId="shift" fill="#0F2942" />
              <Bar dataKey="evening" name="Evening" stackId="shift" fill="#15803D" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        );
      }

      case 'monthly-collections': {
        const rows = (monthlyData?.rows ?? []).map((r) => ({
          label: formatMonthLabel(r.period),
          cow: centilitresToNumericLitres(r.cowCentilitres),
          buffalo: centilitresToNumericLitres(r.buffaloCentilitres),
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} unit=" L" />
              <Tooltip formatter={(value: number) => [`${value.toFixed(2)} L`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="cow" name="Cow Milk" fill="#1E3A5F" radius={[4, 4, 0, 0]} />
              <Bar dataKey="buffalo" name="Buffalo Milk" fill="#16A34A" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        );
      }

      case 'farmer-wise-collections': {
        const rows = (farmerData?.rows ?? []).slice(0, 10).map((r) => ({
          label: r.farmerCode,
          cow: centilitresToNumericLitres(r.cowCentilitres),
          buffalo: centilitresToNumericLitres(r.buffaloCentilitres),
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} unit=" L" />
              <Tooltip formatter={(value: number) => [`${value.toFixed(2)} L`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="cow" name="Cow (L)" stackId="milk" fill="#0F2942" />
              <Bar dataKey="buffalo" name="Buffalo (L)" stackId="milk" fill="#15803D" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        );
      }

      case 'cow-vs-buffalo': {
        const rows = (comparisonData?.monthlyBreakdown ?? []).map((m) => ({
          label: formatMonthLabel(m.month),
          cow: centilitresToNumericLitres(m.cowCentilitres),
          buffalo: centilitresToNumericLitres(m.buffaloCentilitres),
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} unit=" L" />
              <Tooltip formatter={(value: number) => [`${value.toFixed(2)} L`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="cow" name="Cow (L)" fill="#0F2942" radius={[4, 4, 0, 0]} />
              <Bar dataKey="buffalo" name="Buffalo (L)" fill="#16A34A" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        );
      }

      case 'milk-quality': {
        const rows = (qualityData?.dailyTrend ?? []).map((q) => ({
          label: `${formatShortDate(q.date)} (${q.milkType === 'cow' ? 'C' : 'B'})`,
          fat: q.avgFatTenths / 10,
          snf: q.avgSnfTenths / 10,
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} unit="%" />
              <Tooltip formatter={(value: number) => [`${value.toFixed(1)}%`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Line
                type="monotone"
                dataKey="fat"
                name="Avg Fat %"
                stroke="#0F2942"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
              <Line
                type="monotone"
                dataKey="snf"
                name="Avg SNF %"
                stroke="#15803D"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        );
      }

      case 'payments': {
        const rows = (paymentData?.dailyTrend ?? []).map((p) => ({
          label: formatShortDate(p.date),
          completed: paiseToNumericRupees(p.completedAmountPaise),
          reversed: paiseToNumericRupees(p.reversedAmountPaise),
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `₹${v}`}
              />
              <Tooltip formatter={(value: number) => [`₹${value.toFixed(2)}`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="completed" name="Completed Paid (₹)" fill="#15803D" radius={[4, 4, 0, 0]} />
              <Bar dataKey="reversed" name="Reversed (₹)" fill="#DC2626" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        );
      }

      case 'pending-payments': {
        const rows = (pendingData?.rows ?? []).slice(0, 10).map((r) => ({
          label: r.farmerCode,
          paid: paiseToNumericRupees(r.totalPaidPaise),
          pending: paiseToNumericRupees(Math.max(0, r.pendingBalancePaise)),
        }));
        if (rows.length === 0) return renderNoData();
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `₹${v}`}
              />
              <Tooltip formatter={(value: number) => [`₹${value.toFixed(2)}`]} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="paid" name="Settled Paid (₹)" fill="#15803D" radius={[4, 4, 0, 0]} />
              <Bar dataKey="pending" name="Pending Due (₹)" fill="#D97706" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        );
      }
    }
  }

  function renderNoData() {
    return (
      <EmptyState
        icon={BarChart3}
        title="No chart data for current filters"
        description="Adjust the date range or filters to visualize analytics."
      />
    );
  }

  return (
    <Card>
      <CardHeader title={meta.title} subtitle={meta.subtitle} />
      <div className="p-5">
        <div className="h-72 w-full">{renderChartBody()}</div>
      </div>
    </Card>
  );
}
