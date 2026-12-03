import { LucideIcon } from 'lucide-react';
import { Card } from '../ui/Card';

interface KpiCardProps {
  label: string;
  value: string;
  subtext: string;
  icon: LucideIcon;
  accent?: 'navy' | 'green' | 'amber' | 'neutral';
}

const ACCENT_ICON_CLASSES: Record<NonNullable<KpiCardProps['accent']>, string> = {
  navy: 'bg-navy-50 text-navy-800',
  green: 'bg-dairy-50 text-dairy-700',
  amber: 'bg-amber-50 text-amber-700',
  neutral: 'bg-slate-100 text-slate-700',
};

export function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = 'navy',
}: KpiCardProps) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-2 truncate text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {value}
          </p>
        </div>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${ACCENT_ICON_CLASSES[accent]}`}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-2.5 text-xs text-slate-500">{subtext}</p>
    </Card>
  );
}
