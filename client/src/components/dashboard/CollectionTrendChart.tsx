import { BarChart3 } from 'lucide-react';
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
import type { DailyTrendPoint } from '../../types/api';
import { centilitresToNumericLitres, formatShortDate } from '../../utils/format';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

interface CollectionTrendChartProps {
  data: DailyTrendPoint[];
  morningLabel: string;
  eveningLabel: string;
}

export function CollectionTrendChart({
  data,
  morningLabel,
  eveningLabel,
}: CollectionTrendChartProps) {
  const chartData = data.map((point) => ({
    label: formatShortDate(point.date),
    morning: centilitresToNumericLitres(point.morningCentilitres),
    evening: centilitresToNumericLitres(point.eveningCentilitres),
  }));

  return (
    <Card>
      <CardHeader
        title="Collection Trend (Last 14 Days)"
        subtitle="Daily milk intake in litres split by shift"
      />
      <div className="p-5">
        {chartData.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No collection records yet"
            description="Daily Morning and Evening volume trends will appear here once milk collections are recorded."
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
                  dataKey="morning"
                  name={morningLabel}
                  stackId="shift"
                  fill="#0F2942"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="evening"
                  name={eveningLabel}
                  stackId="shift"
                  fill="#15803D"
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
