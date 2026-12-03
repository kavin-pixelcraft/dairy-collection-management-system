import { z } from 'zod';
import {
  COLLECTION_SESSIONS,
  COLLECTION_STATUSES,
  DEFAULT_QUANTITY_BOUNDS,
  MILK_TYPES,
} from '../constants';
import { litresToCentilitres, percentToTenths } from '../utils/money';
import { objectIdSchema } from './common';

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

const quantityCentilitresSchema = z
  .union([z.number(), z.string().trim().min(1)])
  .transform((val, ctx) => {
    try {
      const cl = litresToCentilitres(val);
      if (
        cl < DEFAULT_QUANTITY_BOUNDS.MIN_CENTILITRES ||
        cl > DEFAULT_QUANTITY_BOUNDS.MAX_CENTILITRES
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Quantity must be between 0.10 L and 10,000.00 L',
        });
        return z.NEVER;
      }
      return cl;
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : 'Invalid quantity in litres',
      });
      return z.NEVER;
    }
  });

const percentageTenthsSchema = (label: string) =>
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

export const createCollectionBodySchema = z.object({
  farmerId: objectIdSchema,
  collectionDate: isoDateString,
  session: z.enum(COLLECTION_SESSIONS),
  milkType: z.enum(MILK_TYPES),
  quantityLitres: quantityCentilitresSchema,
  fatPercentage: percentageTenthsSchema('Fat %'),
  snfPercentage: percentageTenthsSchema('SNF %'),
});

export const quoteCollectionQuerySchema = z.object({
  milkType: z.enum(MILK_TYPES),
  collectionDate: isoDateString.optional(),
  quantityLitres: quantityCentilitresSchema,
  fatPercentage: percentageTenthsSchema('Fat %'),
  snfPercentage: percentageTenthsSchema('SNF %'),
});

export const updateCollectionBodySchema = z
  .object({
    milkType: z.enum(MILK_TYPES).optional(),
    quantityLitres: quantityCentilitresSchema.optional(),
    fatPercentage: percentageTenthsSchema('Fat %').optional(),
    snfPercentage: percentageTenthsSchema('SNF %').optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine(
    (data) =>
      data.milkType !== undefined ||
      data.quantityLitres !== undefined ||
      data.fatPercentage !== undefined ||
      data.snfPercentage !== undefined,
    'Provide at least one measurement or milkType field to update'
  );

export const voidCollectionBodySchema = z.object({
  voidReason: z
    .string()
    .trim()
    .min(3, 'Void reason must be at least 3 characters')
    .max(300),
});

export const listCollectionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  dateFrom: isoDateString.optional(),
  dateTo: isoDateString.optional(),
  session: z.enum(['all', ...COLLECTION_SESSIONS]).default('all'),
  milkType: z.enum(['all', ...MILK_TYPES]).default('all'),
  status: z.enum(['all', ...COLLECTION_STATUSES]).default('recorded'),
  farmerId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => v === undefined || /^[0-9a-fA-F]{24}$/.test(v), 'Invalid farmerId'),
});

export type CreateCollectionBody = z.infer<typeof createCollectionBodySchema>;
export type QuoteCollectionQuery = z.infer<typeof quoteCollectionQuerySchema>;
export type UpdateCollectionBody = z.infer<typeof updateCollectionBodySchema>;
export type VoidCollectionBody = z.infer<typeof voidCollectionBodySchema>;
export type ListCollectionsQuery = z.infer<typeof listCollectionsQuerySchema>;
