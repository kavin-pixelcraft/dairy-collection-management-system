export const USER_ROLES = ['admin', 'operator'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const FARMER_STATUSES = ['active', 'inactive'] as const;
export type FarmerStatus = (typeof FARMER_STATUSES)[number];

export const MILK_TYPES = ['cow', 'buffalo'] as const;
export type MilkType = (typeof MILK_TYPES)[number];

export const COLLECTION_SESSIONS = ['morning', 'evening'] as const;
export type CollectionSession = (typeof COLLECTION_SESSIONS)[number];

export const COLLECTION_STATUSES = ['recorded', 'voided'] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];

export const PAYMENT_METHODS = ['cash', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['completed', 'reversed'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const AUDIT_ACTIONS = ['created', 'updated', 'voided', 'reversed'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const DUPLICATE_COLLECTION_POLICIES = ['strict', 'merge'] as const;
export type DuplicateCollectionPolicy = (typeof DUPLICATE_COLLECTION_POLICIES)[number];

export const DEFAULT_QUANTITY_BOUNDS = {
  MIN_CENTILITRES: 10,        // 0.10 L
  MAX_CENTILITRES: 1_000_000, // 10,000.00 L
} as const;

export const DEFAULT_QUALITY_BOUNDS = {
  cow: {
    baseFatTenths: 35,  // 3.5%
    baseSnfTenths: 85,  // 8.5%
    minFatTenths: 20,   // 2.0%
    maxFatTenths: 70,   // 7.0%
    minSnfTenths: 65,   // 6.5%
    maxSnfTenths: 105,  // 10.5%
  },
  buffalo: {
    baseFatTenths: 60,  // 6.0%
    baseSnfTenths: 90,  // 9.0%
    minFatTenths: 40,   // 4.0%
    maxFatTenths: 120,  // 12.0%
    minSnfTenths: 70,   // 7.0%
    maxSnfTenths: 115,  // 11.5%
  },
} as const;
