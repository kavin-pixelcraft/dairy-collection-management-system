export type UserRole = 'admin' | 'operator';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessResponse<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export type MilkType = 'cow' | 'buffalo';
export type FarmerStatus = 'active' | 'inactive';

export interface FarmerBankDetails {
  accountHolder?: string;
  bankName?: string;
  accountNumberMasked?: string;
  accountNumberLast4?: string;
  accountNumber?: string;
  ifscCode?: string;
}

export interface Farmer {
  id: string;
  dairyId: string;
  farmerCode: string;
  name: string;
  phone?: string;
  villageOrAddress: string;
  joiningDate: string;
  milkTypes: MilkType[];
  bankDetails?: FarmerBankDetails;
  status: FarmerStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FarmerDetailResponse {
  farmer: Farmer;
  summary: {
    totalCollectionsCount: number;
    totalLitresCentilitres: number;
    totalEarnedPaise: number | null;
    totalPaidPaise: number | null;
    pendingBalancePaise: number | null;
  };
  recentCollections: Array<{
    id: string;
    collectionDate: string;
    session: 'morning' | 'evening';
    milkType: MilkType;
    quantityCentilitres: number;
    fatTenths: number;
    snfTenths: number;
    ratePerLitrePaise: number;
    totalAmountPaise: number;
    status: string;
  }>;
  recentPayments: Array<{
    id: string;
    paymentNumber: string;
    paymentDate: string;
    amountPaise: number;
    method: 'cash' | 'bank_transfer';
    referenceNumber?: string;
    status: 'completed' | 'reversed';
  }>;
}

export interface FarmerMutationPayload {
  farmerCode?: string;
  name: string;
  phone?: string;
  villageOrAddress: string;
  joiningDate?: string;
  milkTypes: MilkType[];
  bankDetails?: {
    accountHolder?: string;
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
  };
  notes?: string;
}

export interface FarmerMutationResult {
  farmer: Farmer;
  warning?: string;
}

export interface ListFarmersParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: 'all' | FarmerStatus;
  milkType?: 'all' | MilkType;
}

export type CollectionSession = 'morning' | 'evening';
export type CollectionStatus = 'recorded' | 'voided';

export interface MilkCollectionRecord {
  id: string;
  dairyId: string;
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  collectionDate: string;
  session: CollectionSession;
  milkType: MilkType;
  quantityCentilitres: number;
  fatTenths: number;
  snfTenths: number;
  ratePerLitrePaise: number;
  totalAmountPaise: number;
  rateRuleId: string;
  status: CollectionStatus;
  voidReason?: string;
  recordedBy: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionListSummary {
  totalEntries: number;
  totalCentilitres: number;
  morningCentilitres: number;
  eveningCentilitres: number;
  totalAmountPaise: number;
}

export interface CollectionQuoteResult {
  rateRuleId: string;
  milkType: MilkType;
  ratePerLitrePaise: number;
  totalAmountPaise: number;
}

export interface RatesStatusResponse {
  hasCowRate: boolean;
  hasBuffaloRate: boolean;
  cow: {
    id: string;
    baseRatePaise: number;
    baseFatTenths: number;
    baseSnfTenths: number;
    minFatTenths: number;
    maxFatTenths: number;
    minSnfTenths: number;
    maxSnfTenths: number;
  } | null;
  buffalo: {
    id: string;
    baseRatePaise: number;
    baseFatTenths: number;
    baseSnfTenths: number;
    minFatTenths: number;
    maxFatTenths: number;
    minSnfTenths: number;
    maxSnfTenths: number;
  } | null;
}

export interface CreateCollectionPayload {
  farmerId: string;
  collectionDate: string;
  session: CollectionSession;
  milkType: MilkType;
  quantityLitres: string;
  fatPercentage: string;
  snfPercentage: string;
}

export interface UpdateCollectionPayload {
  milkType?: MilkType;
  quantityLitres?: string;
  fatPercentage?: string;
  snfPercentage?: string;
  reason?: string;
}

export interface ListCollectionsParams {
  page?: number;
  limit?: number;
  dateFrom?: string;
  dateTo?: string;
  session?: 'all' | CollectionSession;
  milkType?: 'all' | MilkType;
  status?: 'all' | CollectionStatus;
  farmerId?: string;
}

export type MilkRatePolicyStatus = 'active' | 'scheduled' | 'historical';

export interface MilkRateRule {
  id: string;
  dairyId: string;
  milkType: MilkType;
  effectiveFrom: string;
  isActive: boolean;
  policyStatus?: MilkRatePolicyStatus;
  baseRatePaise: number;
  baseFatTenths: number;
  baseSnfTenths: number;
  fatStepPaise: number;
  snfStepPaise: number;
  minFatTenths: number;
  maxFatTenths: number;
  minSnfTenths: number;
  maxSnfTenths: number;
  minRatePaise: number;
  createdBy: string;
  createdAt: string;
}

export interface ListRatesResponse {
  active: {
    cow: MilkRateRule | null;
    buffalo: MilkRateRule | null;
  };
  history: MilkRateRule[];
}

export interface RateMatrixResponse {
  milkType: MilkType;
  rateRule: MilkRateRule;
  fatLevelsTenths: number[];
  snfLevelsTenths: number[];
  cells: number[][];
}

export interface PublishMilkRatePayload {
  milkType: MilkType;
  effectiveFrom?: string;
  baseRate: string;
  baseFat: string;
  baseSnf: string;
  fatStepRate: string;
  snfStepRate: string;
  minFat: string;
  maxFat: string;
  minSnf: string;
  maxSnf: string;
  minRatePerLitre: string;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code: string;
  errors?: ApiErrorDetail[];
}

export interface AuthUser {
  id: string;
  dairyId: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponseData {
  accessToken: string;
  user: AuthUser;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface DailyTrendPoint {
  date: string;
  morningCentilitres: number;
  eveningCentilitres: number;
  totalCentilitres: number;
  totalAmountPaise: number;
}

export interface MonthlyPerformancePoint {
  month: string;
  cowCentilitres: number;
  buffaloCentilitres: number;
  totalCentilitres: number;
  totalAmountPaise: number;
}

export interface RecentCollectionItem {
  id: string;
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  collectionDate: string;
  session: 'morning' | 'evening';
  milkType: 'cow' | 'buffalo';
  quantityCentilitres: number;
  fatTenths: number;
  snfTenths: number;
  ratePerLitrePaise: number;
  totalAmountPaise: number;
}

export interface DashboardSummary {
  dairy: {
    dairyName: string;
    currencyCode: string;
    currencySymbol: string;
    timezone: string;
    morningSessionLabel: string;
    eveningSessionLabel: string;
  };
  asOfDate: string;
  farmers: {
    total: number;
    active: number;
  };
  today: {
    totalCentilitres: number;
    morningCentilitres: number;
    eveningCentilitres: number;
    totalAmountPaise: number;
    entryCount: number;
  };
  financials: {
    totalPayablePaise: number;
    totalPaidPaise: number;
    pendingBalancePaise: number;
  } | null;
  dailyTrend: DailyTrendPoint[];
  monthlyPerformance: MonthlyPerformancePoint[];
  recentCollections: RecentCollectionItem[];
}

export type PaymentMethod = 'cash' | 'bank_transfer';
export type PaymentStatus = 'completed' | 'reversed';

export interface PaymentAuditEntry {
  action: string;
  actorId: string;
  actorRole: UserRole;
  timestamp: string;
  reason?: string;
  changes?: Record<string, unknown>;
}

export interface PaymentRecord {
  id: string;
  dairyId: string;
  paymentNumber: string;
  idempotencyKey: string;
  farmerId: string;
  farmerCode?: string;
  farmerName?: string;
  amountPaise: number;
  paymentDate: string;
  method: PaymentMethod;
  referenceNumber?: string;
  periodFrom?: string;
  periodTo?: string;
  notes?: string;
  status: PaymentStatus;
  reversalReason?: string;
  reversedBy?: string;
  reversedAt?: string;
  recordedBy: string;
  auditLog: PaymentAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface FarmerBalanceSnapshot {
  totalEarnedPaise: number;
  totalPaidPaise: number;
  pendingBalancePaise: number;
}

export interface FarmerLedgerItem {
  farmerId: string;
  farmerCode: string;
  name: string;
  villageOrAddress: string;
  status: FarmerStatus;
  milkTypes: MilkType[];
  totalEarnedPaise: number;
  totalPaidPaise: number;
  pendingBalancePaise: number;
  completedPaymentsCount: number;
  lastPaymentDate?: string;
}

export interface FarmerLedgerSummary {
  items: FarmerLedgerItem[];
  totals: {
    totalEarnedPaise: number;
    totalPaidPaise: number;
    totalPendingPaise: number;
    farmersWithPendingCount: number;
  };
}

export interface ListPaymentsResponse {
  items: PaymentRecord[];
  summary: {
    completedCount: number;
    reversedCount: number;
    completedAmountPaise: number;
    reversedAmountPaise: number;
  };
}

export interface ListPaymentsParams {
  page?: number;
  limit?: number;
  farmerId?: string;
  status?: 'all' | PaymentStatus;
  method?: 'all' | PaymentMethod;
  dateFrom?: string;
  dateTo?: string;
}

export interface LedgerSummaryParams {
  search?: string;
  balanceStatus?: 'all' | 'pending' | 'settled';
  farmerStatus?: 'all' | FarmerStatus;
}

export interface CreatePaymentPayload {
  farmerId: string;
  amount: string;
  paymentDate: string;
  method: PaymentMethod;
  referenceNumber?: string;
  periodFrom?: string;
  periodTo?: string;
  notes?: string;
  idempotencyKey: string;
}

export interface CreatePaymentResponse {
  payment: PaymentRecord;
  farmerLedger: FarmerBalanceSnapshot;
  idempotentReplay: boolean;
}

export interface ReversePaymentResponse {
  payment: PaymentRecord;
  farmerLedger: FarmerBalanceSnapshot;
}

export interface MonthlyStatementResponse {
  month: string;
  farmer: {
    id: string;
    farmerCode: string;
    name: string;
    villageOrAddress: string;
    status: FarmerStatus;
    milkTypes: MilkType[];
  };
  summary: {
    openingBalancePaise: number;
    monthEarnedPaise: number;
    monthTotalCentilitres: number;
    monthCompletedPaidPaise: number;
    monthReversedPaise: number;
    closingBalancePaise: number;
    currentPendingBalancePaise: number;
    recordedCollectionsCount: number;
    completedPaymentsCount: number;
    reversedPaymentsCount: number;
  };
  collections: Array<{
    id: string;
    collectionDate: string;
    session: CollectionSession;
    milkType: MilkType;
    quantityCentilitres: number;
    fatTenths: number;
    snfTenths: number;
    ratePerLitrePaise: number;
    totalAmountPaise: number;
    status: CollectionStatus;
  }>;
  payments: PaymentRecord[];
}

export type ReportType =
  | 'daily-collections'
  | 'monthly-collections'
  | 'farmer-wise-collections'
  | 'cow-vs-buffalo'
  | 'milk-quality'
  | 'payments'
  | 'pending-payments';

export interface PeriodCollectionRow {
  period: string;
  entryCount: number;
  morningCentilitres: number;
  eveningCentilitres: number;
  cowCentilitres: number;
  buffaloCentilitres: number;
  totalCentilitres: number;
  avgRatePaise: number;
  totalAmountPaise: number;
}

export interface PeriodCollectionReportResponse {
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
    milkType: 'all' | MilkType;
  };
  summary: {
    totalPeriods: number;
    totalEntries: number;
    totalCentilitres: number;
    morningCentilitres: number;
    eveningCentilitres: number;
    cowCentilitres: number;
    buffaloCentilitres: number;
    totalAmountPaise: number;
  };
  rows: PeriodCollectionRow[];
}

export interface FarmerCollectionReportRow {
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  villageOrAddress: string;
  status: FarmerStatus | 'unknown';
  entryCount: number;
  cowCentilitres: number;
  buffaloCentilitres: number;
  totalCentilitres: number;
  weightedFatTenths: number;
  weightedSnfTenths: number;
  avgRatePaise: number;
  totalAmountPaise: number;
}

export interface FarmerWiseCollectionReportResponse {
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
    milkType: 'all' | MilkType;
    farmerId: string | null;
  };
  summary: {
    totalFarmers: number;
    totalEntries: number;
    totalCentilitres: number;
    totalAmountPaise: number;
  };
  rows: FarmerCollectionReportRow[];
}

export interface CowVsBuffaloComparisonItem {
  milkType: MilkType;
  entryCount: number;
  totalCentilitres: number;
  volumeShareBasisPoints: number;
  amountShareBasisPoints: number;
  avgFatTenths: number;
  avgSnfTenths: number;
  avgRatePaise: number;
  totalAmountPaise: number;
}

export interface CowVsBuffaloMonthlyPoint {
  month: string;
  cowCentilitres: number;
  buffaloCentilitres: number;
  cowAmountPaise: number;
  buffaloAmountPaise: number;
  totalCentilitres: number;
  totalAmountPaise: number;
}

export interface CowVsBuffaloReportResponse {
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
  };
  summary: {
    totalEntries: number;
    totalCentilitres: number;
    totalAmountPaise: number;
  };
  comparison: CowVsBuffaloComparisonItem[];
  monthlyBreakdown: CowVsBuffaloMonthlyPoint[];
}

export interface QualityMetrics {
  entryCount: number;
  totalCentilitres: number;
  avgFatTenths: number;
  minFatTenths: number;
  maxFatTenths: number;
  avgSnfTenths: number;
  minSnfTenths: number;
  maxSnfTenths: number;
}

export interface MilkQualityReportResponse {
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
    milkType: 'all' | MilkType;
  };
  overall: QualityMetrics;
  byMilkType: Array<QualityMetrics & { milkType: MilkType }>;
  dailyTrend: Array<QualityMetrics & { date: string; milkType: MilkType }>;
}

export interface PaymentReportRow {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  method: PaymentMethod;
  referenceNumber?: string;
  amountPaise: number;
  status: PaymentStatus;
  reversalReason?: string;
  notes?: string;
}

export interface PaymentReportResponse {
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
    method: 'all' | PaymentMethod;
    status: 'all' | PaymentStatus;
    farmerId: string | null;
  };
  summary: {
    totalEntries: number;
    completedCount: number;
    reversedCount: number;
    completedAmountPaise: number;
    reversedAmountPaise: number;
    cashCompletedPaise: number;
    bankTransferCompletedPaise: number;
  };
  byMethod: Array<{
    method: PaymentMethod;
    completedCount: number;
    completedAmountPaise: number;
    reversedCount: number;
    reversedAmountPaise: number;
  }>;
  dailyTrend: Array<{
    date: string;
    completedCount: number;
    completedAmountPaise: number;
    reversedCount: number;
    reversedAmountPaise: number;
  }>;
  rows: PaymentReportRow[];
}

export interface PendingPaymentReportResponse {
  filters: {
    search: string | null;
    farmerStatus: 'all' | FarmerStatus;
    onlyPending: boolean;
  };
  summary: {
    farmersCount: number;
    farmersWithDuesCount: number;
    totalEarnedPaise: number;
    totalPaidPaise: number;
    totalPendingPaise: number;
  };
  rows: Array<{
    farmerId: string;
    farmerCode: string;
    farmerName: string;
    villageOrAddress: string;
    status: FarmerStatus;
    totalEarnedPaise: number;
    totalPaidPaise: number;
    pendingBalancePaise: number;
    completedPaymentsCount: number;
    lastPaymentDate?: string;
  }>;
}

export interface ReportFilterParams {
  dateFrom?: string;
  dateTo?: string;
  milkType?: 'all' | MilkType;
  farmerId?: string;
  method?: 'all' | PaymentMethod;
  status?: 'all' | PaymentStatus;
  search?: string;
  farmerStatus?: 'all' | FarmerStatus;
  onlyPending?: boolean;
}

export interface DairySettingsDto {
  id: string;
  dairyName: string;
  registrationNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  currencyCode: string;
  currencySymbol: string;
  timezone: string;
  morningSessionLabel: string;
  morningCutoffTime: string;
  eveningSessionLabel: string;
  eveningCutoffTime: string;
  allowOverpayment: boolean;
  duplicateCollectionPolicy: 'strict' | 'merge';
  createdAt: string;
  updatedAt: string;
}

export interface UpdateDairySettingsPayload {
  dairyName?: string;
  registrationNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  timezone?: string;
  morningSessionLabel?: string;
  morningCutoffTime?: string;
  eveningSessionLabel?: string;
  eveningCutoffTime?: string;
}

export interface UpdateProfilePayload {
  name?: string;
  email?: string;
}

export interface CreateUserPayload {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}
