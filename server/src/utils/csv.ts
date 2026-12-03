export type CsvPrimitive = string | number | boolean | null | undefined;

export interface CsvColumn<T> {
  header: string;
  getValue: (row: T) => CsvPrimitive;
}

const SAFE_NEGATIVE_DECIMAL_REGEX = /^-\d+(?:\.\d+)?$/;
const DANGEROUS_FORMULA_PREFIX_REGEX = /^[=+@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/DDE attacks) for string values while
 * keeping genuine negative numeric literals (e.g., "-50.00") safe as numeric text.
 */
export function sanitizeCsvCellText(raw: string): string {
  if (raw.length === 0) return '';

  const needsFormulaGuard =
    DANGEROUS_FORMULA_PREFIX_REGEX.test(raw) ||
    (raw.startsWith('-') && !SAFE_NEGATIVE_DECIMAL_REGEX.test(raw));

  return needsFormulaGuard ? `'${raw}` : raw;
}

export function formatCsvCell(value: CsvPrimitive): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  const sanitized = sanitizeCsvCellText(String(value));
  if (/[",\r\n]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function buildCsv<T>(columns: CsvColumn<T>[], rows: T[]): string {
  const headerLine = columns.map((col) => formatCsvCell(col.header)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((col) => formatCsvCell(col.getValue(row))).join(',')
  );

  return [headerLine, ...dataLines].join('\r\n') + '\r\n';
}
