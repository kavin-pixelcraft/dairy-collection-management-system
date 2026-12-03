export function formatRupeesFromPaise(paise: number, symbol = '₹'): string {
  const isNegative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const formattedWhole = whole.toLocaleString('en-IN');
  return `${isNegative ? '-' : ''}${symbol}${formattedWhole}.${frac}`;
}

export function formatLitresFromCentilitres(centilitres: number): string {
  const abs = Math.max(0, Math.trunc(centilitres));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${whole.toLocaleString('en-IN')}.${frac} L`;
}

export function centilitresToNumericLitres(centilitres: number): number {
  return Math.trunc(centilitres) / 100;
}

export function paiseToNumericRupees(paise: number): number {
  return Math.trunc(paise) / 100;
}

export function formatPercentFromTenths(tenths: number): string {
  const abs = Math.max(0, Math.trunc(tenths));
  const whole = Math.floor(abs / 10);
  const frac = abs % 10;
  return `${whole}.${frac}%`;
}

export function formatBasisPointsPercent(basisPoints: number): string {
  const abs = Math.max(0, Math.trunc(basisPoints));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${whole}.${frac}%`;
}

export function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function formatMonthLabel(yearMonth: string): string {
  const [year, month] = yearMonth.split('-').map(Number);
  if (!year || !month) return yearMonth;
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
}
