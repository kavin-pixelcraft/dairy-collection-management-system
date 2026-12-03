import { z } from 'zod';
import { MILK_TYPES } from '../constants';
import { percentToTenths, rupeesToPaise } from '../utils/money';
import { objectIdSchema } from './common';

const rupeesSchema = (label: string, allowNegative = false) =>
  z.union([z.number(), z.string().trim().min(1)]).transform((val, ctx) => {
    try {
      return rupeesToPaise(val, allowNegative);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : `Invalid ${label}`,
      });
      return z.NEVER;
    }
  });

const percentTenthsSchema = (label: string) =>
  z.union([z.number(), z.string().trim().min(1)]).transform((val, ctx) => {
    try {
      return percentToTenths(val, label);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : `Invalid ${label}`,
      });
      return z.NEVER;
    }
  });

export const createMilkRateBodySchema = z
  .object({
    milkType: z.enum(MILK_TYPES),
    effectiveFrom: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'effectiveFrom must be in YYYY-MM-DD format')
      .optional(),
    baseRate: rupeesSchema('Base rate'),
    baseFat: percentTenthsSchema('Base Fat %'),
    baseSnf: percentTenthsSchema('Base SNF %'),
    fatStepRate: rupeesSchema('Fat step rate', true),
    snfStepRate: rupeesSchema('SNF step rate', true),
    minFat: percentTenthsSchema('Minimum Fat %'),
    maxFat: percentTenthsSchema('Maximum Fat %'),
    minSnf: percentTenthsSchema('Minimum SNF %'),
    maxSnf: percentTenthsSchema('Maximum SNF %'),
    minRatePerLitre: rupeesSchema('Minimum floor rate'),
  })
  .superRefine((data, ctx) => {
    if (data.minFat > data.baseFat || data.baseFat > data.maxFat) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseFat'],
        message: 'Base Fat % must fall between Min Fat % and Max Fat %',
      });
    }
    if (data.minSnf > data.baseSnf || data.baseSnf > data.maxSnf) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseSnf'],
        message: 'Base SNF % must fall between Min SNF % and Max SNF %',
      });
    }
    if (data.minRatePerLitre > data.baseRate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minRatePerLitre'],
        message: 'Minimum floor rate cannot exceed the base rate',
      });
    }
    if (data.maxFat > 150) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxFat'],
        message: 'Maximum Fat % cannot exceed 15.0%',
      });
    }
    if (data.maxSnf > 150) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxSnf'],
        message: 'Maximum SNF % cannot exceed 15.0%',
      });
    }
  });

export const listMilkRatesQuerySchema = z.object({
  milkType: z.enum(['all', ...MILK_TYPES]).default('all'),
});

export const rateMatrixQuerySchema = z.object({
  milkType: z.enum(MILK_TYPES).default('cow'),
  rateRuleId: objectIdSchema.optional(),
});

export type CreateMilkRateBody = z.infer<typeof createMilkRateBodySchema>;
export type ListMilkRatesQuery = z.infer<typeof listMilkRatesQuerySchema>;
export type RateMatrixQuery = z.infer<typeof rateMatrixQuerySchema>;
