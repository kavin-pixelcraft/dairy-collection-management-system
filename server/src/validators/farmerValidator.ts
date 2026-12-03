import { z } from 'zod';
import { FARMER_STATUSES, MILK_TYPES } from '../constants';

const optionalPhoneSchema = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .refine(
    (val) => val === undefined || /^[0-9+\-\s]{7,20}$/.test(val),
    'Phone number must be 7 to 20 characters (digits, +, -, or spaces)'
  );

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined));

export const bankDetailsInputSchema = z
  .object({
    accountHolder: optionalTrimmedString(120),
    bankName: optionalTrimmedString(120),
    accountNumber: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val.replace(/\s+/g, '') : undefined))
      .refine(
        (val) => val === undefined || /^[0-9]{6,22}$/.test(val),
        'Bank account number must be 6 to 22 digits'
      ),
    ifscCode: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val.toUpperCase() : undefined))
      .refine(
        (val) => val === undefined || /^[A-Z0-9]{4,20}$/.test(val),
        'IFSC code must be 4 to 20 alphanumeric characters'
      ),
  })
  .optional();

export const createFarmerBodySchema = z.object({
  farmerCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(30)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined))
    .refine(
      (val) => val === undefined || /^[A-Z0-9_-]{3,30}$/.test(val),
      'Farmer ID must be 3 to 30 uppercase letters, digits, hyphens, or underscores'
    ),
  name: z.string().trim().min(2, 'Farmer name must be at least 2 characters').max(120),
  phone: optionalPhoneSchema,
  villageOrAddress: z
    .string()
    .trim()
    .min(2, 'Village or address must be at least 2 characters')
    .max(250),
  joiningDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date must be in YYYY-MM-DD format')
    .optional(),
  milkTypes: z
    .array(z.enum(MILK_TYPES))
    .min(1, 'Select at least one milk type')
    .transform((arr) => Array.from(new Set(arr))),
  bankDetails: bankDetailsInputSchema,
  notes: optionalTrimmedString(500),
});

export const updateFarmerBodySchema = z
  .object({
    name: z.string().trim().min(2, 'Farmer name must be at least 2 characters').max(120).optional(),
    phone: optionalPhoneSchema,
    villageOrAddress: z
      .string()
      .trim()
      .min(2, 'Village or address must be at least 2 characters')
      .max(250)
      .optional(),
    joiningDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date must be in YYYY-MM-DD format')
      .optional(),
    milkTypes: z
      .array(z.enum(MILK_TYPES))
      .min(1, 'Select at least one milk type')
      .transform((arr) => Array.from(new Set(arr)))
      .optional(),
    bankDetails: bankDetailsInputSchema,
    notes: optionalTrimmedString(500),
  })
  .refine((data) => Object.keys(data).length > 0, 'At least one field must be provided to update');

export const updateFarmerStatusBodySchema = z.object({
  status: z.enum(FARMER_STATUSES),
});

export const listFarmersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).optional(),
  status: z.enum(['all', ...FARMER_STATUSES]).default('all'),
  milkType: z.enum(['all', ...MILK_TYPES]).default('all'),
});

export type CreateFarmerBody = z.infer<typeof createFarmerBodySchema>;
export type UpdateFarmerBody = z.infer<typeof updateFarmerBodySchema>;
export type UpdateFarmerStatusBody = z.infer<typeof updateFarmerStatusBodySchema>;
export type ListFarmersQuery = z.infer<typeof listFarmersQuerySchema>;
