import { z } from 'zod';
import {
  FARMER_STATUSES,
  MILK_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from '../constants';

export const REPORT_TYPES = [
  'daily-collections',
  'monthly-collections',
  'farmer-wise-collections',
  'cow-vs-buffalo',
  'milk-quality',
  'payments',
  'pending-payments',
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

const optionalObjectIdSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined))
  .refine((v) => v === undefined || /^[0-9a-fA-F]{24}$/.test(v), 'Invalid MongoDB ObjectId');

const optionalTrimmedSearch = z
  .string()
  .trim()
  .max(100, 'Search query cannot exceed 100 characters')
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const booleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((val) => {
    if (val === undefined) return true;
    if (typeof val === 'boolean') return val;
    return val === 'true' || val === '1';
  });

function validateDateRange(
  data: { dateFrom?: string; dateTo?: string },
  ctx: z.RefinementCtx
): void {
  if (data.dateFrom && data.dateTo && data.dateFrom > data.dateTo) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dateTo'],
      message: 'dateTo cannot be earlier than dateFrom',
    });
  }
}

export const collectionReportQuerySchema = z
  .object({
    dateFrom: isoDateString.optional(),
    dateTo: isoDateString.optional(),
    milkType: z.enum(['all', ...MILK_TYPES]).default('all'),
  })
  .superRefine(validateDateRange);

export const farmerCollectionReportQuerySchema = z
  .object({
    dateFrom: isoDateString.optional(),
    dateTo: isoDateString.optional(),
    milkType: z.enum(['all', ...MILK_TYPES]).default('all'),
    farmerId: optionalObjectIdSchema,
  })
  .superRefine(validateDateRange);

export const cowVsBuffaloReportQuerySchema = z
  .object({
    dateFrom: isoDateString.optional(),
    dateTo: isoDateString.optional(),
  })
  .superRefine(validateDateRange);

export const milkQualityReportQuerySchema = z
  .object({
    dateFrom: isoDateString.optional(),
    dateTo: isoDateString.optional(),
    milkType: z.enum(['all', ...MILK_TYPES]).default('all'),
  })
  .superRefine(validateDateRange);

export const paymentReportQuerySchema = z
  .object({
    dateFrom: isoDateString.optional(),
    dateTo: isoDateString.optional(),
    method: z.enum(['all', ...PAYMENT_METHODS]).default('all'),
    status: z.enum(['all', ...PAYMENT_STATUSES]).default('all'),
    farmerId: optionalObjectIdSchema,
  })
  .superRefine(validateDateRange);

export const pendingPaymentReportQuerySchema = z.object({
  search: optionalTrimmedSearch,
  farmerStatus: z.enum(['all', ...FARMER_STATUSES]).default('all'),
  onlyPending: booleanQuerySchema,
});

export const reportTypeParamSchema = z.object({
  reportType: z.enum(REPORT_TYPES),
});

export type CollectionReportQuery = z.infer<typeof collectionReportQuerySchema>;
export type FarmerCollectionReportQuery = z.infer<typeof farmerCollectionReportQuerySchema>;
export type CowVsBuffaloReportQuery = z.infer<typeof cowVsBuffaloReportQuerySchema>;
export type MilkQualityReportQuery = z.infer<typeof milkQualityReportQuerySchema>;
export type PaymentReportQuery = z.infer<typeof paymentReportQuerySchema>;
export type PendingPaymentReportQuery = z.infer<typeof pendingPaymentReportQuerySchema>;
