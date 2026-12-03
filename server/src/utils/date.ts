const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalizes a YYYY-MM-DD date string or Date to UTC midnight (YYYY-MM-DDT00:00:00.000Z),
 * preventing timezone drift between morning and evening shift records.
 */
export function normalizeUtcDateKey(input: string | Date): Date {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new Error('Invalid date provided');
    }
    return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  }

  const trimmed = input.trim();
  if (ISO_DATE_REGEX.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    if (!y || !m || !d) {
      throw new Error(`Invalid date string "${input}"`);
    }
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      throw new Error(`Invalid calendar date "${input}"`);
    }
    return dt;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date string "${input}"`);
  }
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
}

export function formatUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}
