import { z } from 'zod';
import { PAYMENT_METHODS, PAYMENT_STATUSES } from '../constants';
import { rupeesToPaise } from '../utils/money';
import { objectIdSchema } from './common';

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

const yearMonthString = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format');

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .optional();

const positiveAmountPaiseSchema = z
  .union([z.number(), z.string().trim().min(1, 'Payment amount is required')])
  .transform((val, ctx) => {
    try {
      const paise = rupeesToPaise(val, false);
      if (paise <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Payment amount must be greater than ₹0.00',
        });
        return z.NEVER;
      }
      return paise;
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : 'Invalid payment amount',
      });
      return z.NEVER;
    }
  });

export const createPaymentBodySchema = z
  .object({
    farmerId: objectIdSchema,
    amount: positiveAmountPaiseSchema,
    paymentDate: isoDateString,
    method: z.enum(PAYMENT_METHODS),
    referenceNumber: optionalTrimmedString(100),
    periodFrom: isoDateString.optional(),
    periodTo: isoDateString.optional(),
    notes: optionalTrimmedString(400),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'idempotencyKey must be at least 8 characters')
      .max(100, 'idempotencyKey cannot exceed 100 characters'),
  })
  .superRefine((data, ctx) => {
    if (data.method === 'bank_transfer' && !data.referenceNumber) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['referenceNumber'],
        message: 'Reference number is required for bank transfer payments',
      });
    }
    if (data.periodFrom && data.periodTo && data.periodFrom > data.periodTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['periodTo'],
        message: 'Period end date cannot be earlier than start date',
      });
    }
  });

export const reversePaymentBodySchema = z.object({
  reversalReason: z
    .string()
    .trim()
    .min(3, 'Reversal reason must be at least 3 characters')
    .max(300, 'Reversal reason cannot exceed 300 characters'),
});

export const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  farmerId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => v === undefined || /^[0-9a-fA-F]{24}$/.test(v), 'Invalid farmerId'),
  status: z.enum(['all', ...PAYMENT_STATUSES]).default('all'),
  method: z.enum(['all', ...PAYMENT_METHODS]).default('all'),
  dateFrom: isoDateString.optional(),
  dateTo: isoDateString.optional(),
});

export const ledgerSummaryQuerySchema = z.object({
  search: optionalTrimmedString(100),
  balanceStatus: z.enum(['all', 'pending', 'settled']).default('all'),
  farmerStatus: z.enum(['all', 'active', 'inactive']).default('all'),
});

export const farmerIdParamSchema = z.object({
  farmerId: objectIdSchema,
});

export const monthlyStatementQuerySchema = z.object({
  month: yearMonthString.optional(),
});

export type CreatePaymentBody = z.infer<typeof createPaymentBodySchema>;
export type ReversePaymentBody = z.infer<typeof reversePaymentBodySchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type LedgerSummaryQuery = z.infer<typeof ledgerSummaryQuerySchema>;
export type MonthlyStatementQuery = z.infer<typeof monthlyStatementQuerySchema>;
