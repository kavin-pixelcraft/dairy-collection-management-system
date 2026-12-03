/**
 * Fixed-point integer arithmetic utilities for financial and dairy measurement values.
 *
 * All currency values are represented in integer paise (1 INR = 100 paise).
 * All milk quantities are represented in integer centilitres (1 Litre = 100 centilitres).
 * All Fat% and SNF% values are represented in integer tenths (3.5% = 35 tenths).
 *
 * Never perform floating-point multiplication or division in pricing or ledger math.
 */

const DECIMAL_PATTERN = /^(-)?(\d+)(?:\.(\d+))?$/;

export function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer (received ${String(value)})`);
  }
}

export function assertNonNegativeSafeInteger(value: number, label: string): void {
  assertSafeInteger(value, label);
  if (value < 0) {
    throw new Error(`${label} must be non-negative (received ${value})`);
  }
}

/**
 * Parses a decimal string or number into an exact scaled integer using string shifting,
 * completely avoiding IEEE-754 floating-point drift (e.g., 19.99 * 100 !== 1999 in floats).
 */
export function parseDecimalToScaledInt(
  input: string | number,
  scaleDecimals: number,
  options: { allowNegative?: boolean; label?: string } = {}
): number {
  const { allowNegative = false, label = 'Value' } = options;

  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error(`${label} must be a finite number`);
    }
  }

  const raw = (typeof input === 'number' ? input.toString() : input).trim();
  const match = DECIMAL_PATTERN.exec(raw);
  if (!match) {
    throw new Error(`${label} "${raw}" is not a valid decimal number`);
  }

  const isNegative = Boolean(match[1]);
  if (isNegative && !allowNegative) {
    throw new Error(`${label} cannot be negative`);
  }

  const wholePart = match[2] ?? '0';
  const fracPart = match[3] ?? '';

  if (fracPart.length > scaleDecimals) {
    throw new Error(`${label} supports at most ${scaleDecimals} decimal place(s)`);
  }

  const paddedFrac = fracPart.padEnd(scaleDecimals, '0');
  const combinedDigits = `${wholePart}${paddedFrac}`;
  const magnitude = Number(combinedDigits);

  if (!Number.isSafeInteger(magnitude)) {
    throw new Error(`${label} exceeds safe integer bounds`);
  }

  return isNegative && magnitude !== 0 ? -magnitude : magnitude;
}

export function formatScaledInt(value: number, scaleDecimals: number): string {
  assertSafeInteger(value, 'Scaled integer');

  const isNegative = value < 0;
  const absStr = Math.abs(value).toString();

  if (scaleDecimals === 0) {
    return isNegative ? `-${absStr}` : absStr;
  }

  const padded = absStr.padStart(scaleDecimals + 1, '0');
  const splitIndex = padded.length - scaleDecimals;
  const whole = padded.slice(0, splitIndex);
  const frac = padded.slice(splitIndex);

  return `${isNegative ? '-' : ''}${whole}.${frac}`;
}

export function rupeesToPaise(input: string | number, allowNegative = false): number {
  return parseDecimalToScaledInt(input, 2, { allowNegative, label: 'Amount (INR)' });
}

export function paiseToRupeesString(paise: number): string {
  return formatScaledInt(paise, 2);
}

export function litresToCentilitres(input: string | number): number {
  return parseDecimalToScaledInt(input, 2, { allowNegative: false, label: 'Quantity (Litres)' });
}

export function centilitresToLitresString(centilitres: number): string {
  return formatScaledInt(centilitres, 2);
}

export function percentToTenths(input: string | number, label = 'Percentage'): number {
  return parseDecimalToScaledInt(input, 1, { allowNegative: false, label });
}

export function tenthsToPercentString(tenths: number): string {
  return formatScaledInt(tenths, 1);
}

export interface RateCalculationInput {
  baseRatePaise: number;
  baseFatTenths: number;
  baseSnfTenths: number;
  fatStepPaise: number;
  snfStepPaise: number;
  minRatePaise: number;
  fatTenths: number;
  snfTenths: number;
}

export interface RateCalculationOutput {
  fatSteps: number;
  snfSteps: number;
  rawRatePaise: number;
  effectiveRatePaise: number;
}

/**
 * Pure integer milk rate calculation:
 *   rawRatePaise = baseRatePaise + (fatSteps * fatStepPaise) + (snfSteps * snfStepPaise)
 *   effectiveRatePaise = max(rawRatePaise, minRatePaise, 0)
 */
export function calculateMilkRatePaise(input: RateCalculationInput): RateCalculationOutput {
  assertNonNegativeSafeInteger(input.baseRatePaise, 'baseRatePaise');
  assertNonNegativeSafeInteger(input.baseFatTenths, 'baseFatTenths');
  assertNonNegativeSafeInteger(input.baseSnfTenths, 'baseSnfTenths');
  assertSafeInteger(input.fatStepPaise, 'fatStepPaise');
  assertSafeInteger(input.snfStepPaise, 'snfStepPaise');
  assertNonNegativeSafeInteger(input.minRatePaise, 'minRatePaise');
  assertNonNegativeSafeInteger(input.fatTenths, 'fatTenths');
  assertNonNegativeSafeInteger(input.snfTenths, 'snfTenths');

  const fatSteps = input.fatTenths - input.baseFatTenths;
  const snfSteps = input.snfTenths - input.baseSnfTenths;

  const rawRatePaise =
    input.baseRatePaise +
    fatSteps * input.fatStepPaise +
    snfSteps * input.snfStepPaise;

  const effectiveRatePaise = Math.max(rawRatePaise, input.minRatePaise, 0);
  assertNonNegativeSafeInteger(effectiveRatePaise, 'effectiveRatePaise');

  return {
    fatSteps,
    snfSteps,
    rawRatePaise,
    effectiveRatePaise,
  };
}

/**
 * Computes final collection payable amount strictly in integer paise with ROUND_HALF_UP:
 *   totalAmountPaise = floor((quantityCentilitres * ratePerLitrePaise + 50) / 100)
 *
 * Uses BigInt intermediate multiplication so even large bulk entries never overflow,
 * while guaranteeing zero floating-point division.
 */
export function calculateCollectionTotalPaise(
  quantityCentilitres: number,
  ratePerLitrePaise: number
): number {
  assertNonNegativeSafeInteger(quantityCentilitres, 'quantityCentilitres');
  assertNonNegativeSafeInteger(ratePerLitrePaise, 'ratePerLitrePaise');

  const numerator = BigInt(quantityCentilitres) * BigInt(ratePerLitrePaise) + 50n;
  const total = Number(numerator / 100n);
  assertNonNegativeSafeInteger(total, 'totalAmountPaise');
  return total;
}
