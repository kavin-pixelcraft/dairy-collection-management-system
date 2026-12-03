import { TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MonthlyPerformancePoint } from '../../types/api';
import { centilitresToNumericLitres, formatMonthLabel } from '../../utils/format';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

export function MonthlyPerformanceChart({ data }: { data: MonthlyPerformancePoint[] }) {
  const chartData = data.map((point) => ({
    label: formatMonthLabel(point.month),
    cow: centilitresToNumericLitres(point.cowCentilitres),
    buffalo: centilitresToNumericLitres(point.buffaloCentilitres),
  }));

  return (
    <Card>
      <CardHeader
        title="Monthly Performance (Last 6 Months)"
        subtitle="Cow vs. Buffalo milk procurement volume"
      />
      <div className="p-5">
        {chartData.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            title="No monthly history yet"
            description="Monthly Cow and Buffalo volume analytics will populate automatically from recorded collections."
          />
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  unit=" L"
                />
                <Tooltip
                  formatter={(value: number) => [`${value.toFixed(2)} L`]}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="cow"
                  name="Cow Milk"
                  fill="#1E3A5F"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="buffalo"
                  name="Buffalo Milk"
                  fill="#16A34A"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </Card>
  );
}
