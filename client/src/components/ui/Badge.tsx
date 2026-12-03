import { ReactNode } from 'react';

type BadgeVariant = 'neutral' | 'navy' | 'green' | 'amber' | 'red';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  navy: 'bg-navy-50 text-navy-800 border-navy-100',
  green: 'bg-dairy-50 text-dairy-700 border-dairy-100',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
};

export function Badge({
  variant = 'neutral',
  children,
}: {
  variant?: BadgeVariant;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${BADGE_CLASSES[variant]}`}
    >
      {children}
    </span>
  );
}
