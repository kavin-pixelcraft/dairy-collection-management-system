import { FilterQuery, Types } from 'mongoose';
import {
  FARMER_STATUSES,
  FarmerStatus,
  MilkType,
  PaymentMethod,
  PaymentStatus,
  UserRole,
} from '../constants';
import {
  Farmer,
  IMilkCollectionDocument,
  IPaymentDocument,
  MilkCollection,
  Payment,
} from '../models';
import { ApiError } from '../utils/ApiError';
import { buildCsv } from '../utils/csv';
import { formatUtcDateKey, normalizeUtcDateKey } from '../utils/date';
import {
  centilitresToLitresString,
  paiseToRupeesString,
  tenthsToPercentString,
} from '../utils/money';
import {
  CollectionReportQuery,
  CowVsBuffaloReportQuery,
  FarmerCollectionReportQuery,
  MilkQualityReportQuery,
  PaymentReportQuery,
  PendingPaymentReportQuery,
  ReportType,
  collectionReportQuerySchema,
  cowVsBuffaloReportQuerySchema,
  farmerCollectionReportQuerySchema,
  milkQualityReportQuerySchema,
  paymentReportQuerySchema,
  pendingPaymentReportQuerySchema,
} from '../validators/reportValidator';
import { getFarmerLedger } from './paymentService';

const ADMIN_ONLY_REPORTS = new Set<ReportType>(['payments', 'pending-payments']);

export function assertReportAccess(role: UserRole, reportType: ReportType): void {
  if (ADMIN_ONLY_REPORTS.has(reportType) && role !== 'admin') {
    throw ApiError.forbidden(
      'Payment and pending balance reports are restricted to administrators',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
}

/**
 * Pure BigInt ROUND_HALF_UP integer division (floor((2 * |num| + den) / (2 * den))).
 * Avoids IEEE-754 floating-point drift on weighted rate/quality/share calculations.
 */
export function roundedDivideHalfUp(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) {
    return 0;
  }
  const isNegative = numerator < 0n;
  const absNum = isNegative ? -numerator : numerator;
  const quotient = (absNum * 2n + denominator) / (2n * denominator);
  const result = isNegative && quotient !== 0n ? -Number(quotient) : Number(quotient);
  return result;
}

function buildCollectionMatch(
  dairyId: Types.ObjectId,
  options: {
    dateFrom?: string;
    dateTo?: string;
    milkType?: 'all' | MilkType;
    farmerId?: string;
  }
): FilterQuery<IMilkCollectionDocument> {
  const match: FilterQuery<IMilkCollectionDocument> = {
    dairyId,
    status: 'recorded',
  };

  if (options.milkType && options.milkType !== 'all') {
    match.milkType = options.milkType;
  }
  if (options.farmerId) {
    match.farmer = new Types.ObjectId(options.farmerId);
  }
  if (options.dateFrom || options.dateTo) {
    match.collectionDate = {};
    if (options.dateFrom) {
      match.collectionDate.$gte = normalizeUtcDateKey(options.dateFrom);
    }
    if (options.dateTo) {
      match.collectionDate.$lte = normalizeUtcDateKey(options.dateTo);
    }
  }

  return match;
}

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

export interface PeriodCollectionReportResult {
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

async function aggregateCollectionsByPeriod(
  dairyId: Types.ObjectId,
  query: CollectionReportQuery,
  dateFormat: '%Y-%m-%d' | '%Y-%m'
): Promise<PeriodCollectionReportResult> {
  const match = buildCollectionMatch(dairyId, query);

  const aggRows = await MilkCollection.aggregate<{
    _id: string;
    entryCount: number;
    morningCentilitres: number;
    eveningCentilitres: number;
    cowCentilitres: number;
    buffaloCentilitres: number;
    totalCentilitres: number;
    totalAmountPaise: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: { $dateToString: { format: dateFormat, date: '$collectionDate' } },
        entryCount: { $sum: 1 },
        morningCentilitres: {
          $sum: { $cond: [{ $eq: ['$session', 'morning'] }, '$quantityCentilitres', 0] },
        },
        eveningCentilitres: {
          $sum: { $cond: [{ $eq: ['$session', 'evening'] }, '$quantityCentilitres', 0] },
        },
        cowCentilitres: {
          $sum: { $cond: [{ $eq: ['$milkType', 'cow'] }, '$quantityCentilitres', 0] },
        },
        buffaloCentilitres: {
          $sum: { $cond: [{ $eq: ['$milkType', 'buffalo'] }, '$quantityCentilitres', 0] },
        },
        totalCentilitres: { $sum: '$quantityCentilitres' },
        totalAmountPaise: { $sum: '$totalAmountPaise' },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  let totalEntries = 0;
  let totalCentilitres = 0;
  let morningCentilitres = 0;
  let eveningCentilitres = 0;
  let cowCentilitres = 0;
  let buffaloCentilitres = 0;
  let totalAmountPaise = 0;

  const rows: PeriodCollectionRow[] = aggRows.map((r) => {
    totalEntries += r.entryCount;
    totalCentilitres += r.totalCentilitres;
    morningCentilitres += r.morningCentilitres;
    eveningCentilitres += r.eveningCentilitres;
    cowCentilitres += r.cowCentilitres;
    buffaloCentilitres += r.buffaloCentilitres;
    totalAmountPaise += r.totalAmountPaise;

    return {
      period: r._id,
      entryCount: r.entryCount,
      morningCentilitres: r.morningCentilitres,
      eveningCentilitres: r.eveningCentilitres,
      cowCentilitres: r.cowCentilitres,
      buffaloCentilitres: r.buffaloCentilitres,
      totalCentilitres: r.totalCentilitres,
      avgRatePaise: roundedDivideHalfUp(
        BigInt(r.totalAmountPaise) * 100n,
        BigInt(r.totalCentilitres)
      ),
      totalAmountPaise: r.totalAmountPaise,
    };
  });

  return {
    filters: {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      milkType: query.milkType,
    },
    summary: {
      totalPeriods: rows.length,
      totalEntries,
      totalCentilitres,
      morningCentilitres,
      eveningCentilitres,
      cowCentilitres,
      buffaloCentilitres,
      totalAmountPaise,
    },
    rows,
  };
}

export async function getDailyCollectionReport(
  dairyId: Types.ObjectId,
  query: CollectionReportQuery
): Promise<PeriodCollectionReportResult> {
  return aggregateCollectionsByPeriod(dairyId, query, '%Y-%m-%d');
}

export async function getMonthlyCollectionReport(
  dairyId: Types.ObjectId,
  query: CollectionReportQuery
): Promise<PeriodCollectionReportResult> {
  return aggregateCollectionsByPeriod(dairyId, query, '%Y-%m');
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

export interface FarmerCollectionReportResult {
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

export async function getFarmerWiseCollectionReport(
  dairyId: Types.ObjectId,
  query: FarmerCollectionReportQuery
): Promise<FarmerCollectionReportResult> {
  const match = buildCollectionMatch(dairyId, query);

  const aggRows = await MilkCollection.aggregate<{
    _id: Types.ObjectId;
    farmerCodeSnapshot: string;
    farmerNameSnapshot: string;
    entryCount: number;
    cowCentilitres: number;
    buffaloCentilitres: number;
    totalCentilitres: number;
    totalAmountPaise: number;
    fatWeightedSum: number;
    snfWeightedSum: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: '$farmer',
        farmerCodeSnapshot: { $last: '$farmerCodeSnapshot' },
        farmerNameSnapshot: { $last: '$farmerNameSnapshot' },
        entryCount: { $sum: 1 },
        cowCentilitres: {
          $sum: { $cond: [{ $eq: ['$milkType', 'cow'] }, '$quantityCentilitres', 0] },
        },
        buffaloCentilitres: {
          $sum: { $cond: [{ $eq: ['$milkType', 'buffalo'] }, '$quantityCentilitres', 0] },
        },
        totalCentilitres: { $sum: '$quantityCentilitres' },
        totalAmountPaise: { $sum: '$totalAmountPaise' },
        fatWeightedSum: {
          $sum: { $multiply: ['$fatTenths', '$quantityCentilitres'] },
        },
        snfWeightedSum: {
          $sum: { $multiply: ['$snfTenths', '$quantityCentilitres'] },
        },
      },
    },
  ]);

  const farmerIds = aggRows.map((r) => r._id);
  const farmerDocs =
    farmerIds.length > 0
      ? await Farmer.find({ dairyId, _id: { $in: farmerIds } })
          .select('farmerCode name villageOrAddress status')
          .lean()
      : [];
  const farmerMap = new Map(farmerDocs.map((f) => [String(f._id), f]));

  let totalEntries = 0;
  let totalCentilitres = 0;
  let totalAmountPaise = 0;

  const rows: FarmerCollectionReportRow[] = aggRows.map((r) => {
    totalEntries += r.entryCount;
    totalCentilitres += r.totalCentilitres;
    totalAmountPaise += r.totalAmountPaise;

    const farmer = farmerMap.get(String(r._id));

    return {
      farmerId: String(r._id),
      farmerCode: farmer?.farmerCode ?? r.farmerCodeSnapshot,
      farmerName: farmer?.name ?? r.farmerNameSnapshot,
      villageOrAddress: farmer?.villageOrAddress ?? '—',
      status: farmer?.status ?? 'unknown',
      entryCount: r.entryCount,
      cowCentilitres: r.cowCentilitres,
      buffaloCentilitres: r.buffaloCentilitres,
      totalCentilitres: r.totalCentilitres,
      weightedFatTenths: roundedDivideHalfUp(
        BigInt(r.fatWeightedSum),
        BigInt(r.totalCentilitres)
      ),
      weightedSnfTenths: roundedDivideHalfUp(
        BigInt(r.snfWeightedSum),
        BigInt(r.totalCentilitres)
      ),
      avgRatePaise: roundedDivideHalfUp(
        BigInt(r.totalAmountPaise) * 100n,
        BigInt(r.totalCentilitres)
      ),
      totalAmountPaise: r.totalAmountPaise,
    };
  });

  rows.sort((a, b) => {
    if (b.totalCentilitres !== a.totalCentilitres) {
      return b.totalCentilitres - a.totalCentilitres;
    }
    return a.farmerCode.localeCompare(b.farmerCode);
  });

  return {
    filters: {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      milkType: query.milkType,
      farmerId: query.farmerId ?? null,
    },
    summary: {
      totalFarmers: rows.length,
      totalEntries,
      totalCentilitres,
      totalAmountPaise,
    },
    rows,
  };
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

export interface CowVsBuffaloReportResult {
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

export async function getCowVsBuffaloReport(
  dairyId: Types.ObjectId,
  query: CowVsBuffaloReportQuery
): Promise<CowVsBuffaloReportResult> {
  const match = buildCollectionMatch(dairyId, query);

  const [byTypeAgg, monthlyAgg] = await Promise.all([
    MilkCollection.aggregate<{
      _id: MilkType;
      entryCount: number;
      totalCentilitres: number;
      totalAmountPaise: number;
      fatWeightedSum: number;
      snfWeightedSum: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: '$milkType',
          entryCount: { $sum: 1 },
          totalCentilitres: { $sum: '$quantityCentilitres' },
          totalAmountPaise: { $sum: '$totalAmountPaise' },
          fatWeightedSum: {
            $sum: { $multiply: ['$fatTenths', '$quantityCentilitres'] },
          },
          snfWeightedSum: {
            $sum: { $multiply: ['$snfTenths', '$quantityCentilitres'] },
          },
        },
      },
    ]),
    MilkCollection.aggregate<{
      _id: string;
      cowCentilitres: number;
      buffaloCentilitres: number;
      cowAmountPaise: number;
      buffaloAmountPaise: number;
      totalCentilitres: number;
      totalAmountPaise: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$collectionDate' } },
          cowCentilitres: {
            $sum: { $cond: [{ $eq: ['$milkType', 'cow'] }, '$quantityCentilitres', 0] },
          },
          buffaloCentilitres: {
            $sum: { $cond: [{ $eq: ['$milkType', 'buffalo'] }, '$quantityCentilitres', 0] },
          },
          cowAmountPaise: {
            $sum: { $cond: [{ $eq: ['$milkType', 'cow'] }, '$totalAmountPaise', 0] },
          },
          buffaloAmountPaise: {
            $sum: { $cond: [{ $eq: ['$milkType', 'buffalo'] }, '$totalAmountPaise', 0] },
          },
          totalCentilitres: { $sum: '$quantityCentilitres' },
          totalAmountPaise: { $sum: '$totalAmountPaise' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const byTypeMap = new Map(byTypeAgg.map((r) => [r._id, r]));

  let totalEntries = 0;
  let totalCentilitres = 0;
  let totalAmountPaise = 0;
  for (const row of byTypeAgg) {
    totalEntries += row.entryCount;
    totalCentilitres += row.totalCentilitres;
    totalAmountPaise += row.totalAmountPaise;
  }

  const milkTypes: MilkType[] = ['cow', 'buffalo'];
  const comparison: CowVsBuffaloComparisonItem[] = milkTypes.map((type) => {
    const row = byTypeMap.get(type);
    const cl = row?.totalCentilitres ?? 0;
    const paise = row?.totalAmountPaise ?? 0;
    const count = row?.entryCount ?? 0;

    return {
      milkType: type,
      entryCount: count,
      totalCentilitres: cl,
      volumeShareBasisPoints: roundedDivideHalfUp(BigInt(cl) * 10_000n, BigInt(totalCentilitres)),
      amountShareBasisPoints: roundedDivideHalfUp(BigInt(paise) * 10_000n, BigInt(totalAmountPaise)),
      avgFatTenths: roundedDivideHalfUp(BigInt(row?.fatWeightedSum ?? 0), BigInt(cl)),
      avgSnfTenths: roundedDivideHalfUp(BigInt(row?.snfWeightedSum ?? 0), BigInt(cl)),
      avgRatePaise: roundedDivideHalfUp(BigInt(paise) * 100n, BigInt(cl)),
      totalAmountPaise: paise,
    };
  });

  return {
    filters: {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
    },
    summary: {
      totalEntries,
      totalCentilitres,
      totalAmountPaise,
    },
    comparison,
    monthlyBreakdown: monthlyAgg.map((m) => ({
      month: m._id,
      cowCentilitres: m.cowCentilitres,
      buffaloCentilitres: m.buffaloCentilitres,
      cowAmountPaise: m.cowAmountPaise,
      buffaloAmountPaise: m.buffaloAmountPaise,
      totalCentilitres: m.totalCentilitres,
      totalAmountPaise: m.totalAmountPaise,
    })),
  };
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

export interface MilkQualityReportResult {
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
    milkType: 'all' | MilkType;
  };
  overall: QualityMetrics;
  byMilkType: Array<QualityMetrics & { milkType: MilkType }>;
  dailyTrend: Array<QualityMetrics & { date: string; milkType: MilkType }>;
}

interface QualityAggRow {
  entryCount: number;
  totalCentilitres: number;
  fatWeightedSum: number;
  snfWeightedSum: number;
  minFatTenths: number;
  maxFatTenths: number;
  minSnfTenths: number;
  maxSnfTenths: number;
}

function mapQualityMetrics(row?: QualityAggRow): QualityMetrics {
  if (!row || row.entryCount === 0) {
    return {
      entryCount: 0,
      totalCentilitres: 0,
      avgFatTenths: 0,
      minFatTenths: 0,
      maxFatTenths: 0,
      avgSnfTenths: 0,
      minSnfTenths: 0,
      maxSnfTenths: 0,
    };
  }

  return {
    entryCount: row.entryCount,
    totalCentilitres: row.totalCentilitres,
    avgFatTenths: roundedDivideHalfUp(BigInt(row.fatWeightedSum), BigInt(row.totalCentilitres)),
    minFatTenths: row.minFatTenths,
    maxFatTenths: row.maxFatTenths,
    avgSnfTenths: roundedDivideHalfUp(BigInt(row.snfWeightedSum), BigInt(row.totalCentilitres)),
    minSnfTenths: row.minSnfTenths,
    maxSnfTenths: row.maxSnfTenths,
  };
}

const QUALITY_GROUP_FIELDS = {
  entryCount: { $sum: 1 },
  totalCentilitres: { $sum: '$quantityCentilitres' },
  fatWeightedSum: { $sum: { $multiply: ['$fatTenths', '$quantityCentilitres'] } },
  snfWeightedSum: { $sum: { $multiply: ['$snfTenths', '$quantityCentilitres'] } },
  minFatTenths: { $min: '$fatTenths' },
  maxFatTenths: { $max: '$fatTenths' },
  minSnfTenths: { $min: '$snfTenths' },
  maxSnfTenths: { $max: '$snfTenths' },
};

export async function getMilkQualityReport(
  dairyId: Types.ObjectId,
  query: MilkQualityReportQuery
): Promise<MilkQualityReportResult> {
  const match = buildCollectionMatch(dairyId, query);

  const [overallAgg, byTypeAgg, dailyAgg] = await Promise.all([
    MilkCollection.aggregate<QualityAggRow>([
      { $match: match },
      { $group: { _id: null, ...QUALITY_GROUP_FIELDS } },
    ]),
    MilkCollection.aggregate<QualityAggRow & { _id: MilkType }>([
      { $match: match },
      { $group: { _id: '$milkType', ...QUALITY_GROUP_FIELDS } },
      { $sort: { _id: 1 } },
    ]),
    MilkCollection.aggregate<QualityAggRow & { _id: { date: string; milkType: MilkType } }>([
      { $match: match },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$collectionDate' } },
            milkType: '$milkType',
          },
          ...QUALITY_GROUP_FIELDS,
        },
      },
      { $sort: { '_id.date': 1, '_id.milkType': 1 } },
    ]),
  ]);

  return {
    filters: {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      milkType: query.milkType,
    },
    overall: mapQualityMetrics(overallAgg[0]),
    byMilkType: byTypeAgg.map((row) => ({
      milkType: row._id,
      ...mapQualityMetrics(row),
    })),
    dailyTrend: dailyAgg.map((row) => ({
      date: row._id.date,
      milkType: row._id.milkType,
      ...mapQualityMetrics(row),
    })),
  };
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

export interface PaymentReportResult {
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

export async function getPaymentReport(
  dairyId: Types.ObjectId,
  query: PaymentReportQuery,
  role: UserRole = 'admin'
): Promise<PaymentReportResult> {
  assertReportAccess(role, 'payments');

  const match: FilterQuery<IPaymentDocument> = { dairyId };
  if (query.farmerId) {
    match.farmer = new Types.ObjectId(query.farmerId);
  }
  if (query.method !== 'all') {
    match.method = query.method;
  }
  if (query.status !== 'all') {
    match.status = query.status;
  }
  if (query.dateFrom || query.dateTo) {
    match.paymentDate = {};
    if (query.dateFrom) {
      match.paymentDate.$gte = normalizeUtcDateKey(query.dateFrom);
    }
    if (query.dateTo) {
      match.paymentDate.$lte = normalizeUtcDateKey(query.dateTo);
    }
  }

  const [paymentDocs, byMethodStatusAgg, dailyAgg] = await Promise.all([
    Payment.find(match)
      .populate('farmer', 'farmerCode name')
      .sort({ paymentDate: -1, createdAt: -1 })
      .limit(500)
      .lean(),
    Payment.aggregate<{
      _id: { method: PaymentMethod; status: PaymentStatus };
      count: number;
      amountPaise: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: { method: '$method', status: '$status' },
          count: { $sum: 1 },
          amountPaise: { $sum: '$amountPaise' },
        },
      },
    ]),
    Payment.aggregate<{
      _id: string;
      completedCount: number;
      completedAmountPaise: number;
      reversedCount: number;
      reversedAmountPaise: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$paymentDate' } },
          completedCount: {
            $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
          },
          completedAmountPaise: {
            $sum: { $cond: [{ $eq: ['$status', 'completed'] }, '$amountPaise', 0] },
          },
          reversedCount: {
            $sum: { $cond: [{ $eq: ['$status', 'reversed'] }, 1, 0] },
          },
          reversedAmountPaise: {
            $sum: { $cond: [{ $eq: ['$status', 'reversed'] }, '$amountPaise', 0] },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  let completedCount = 0;
  let reversedCount = 0;
  let completedAmountPaise = 0;
  let reversedAmountPaise = 0;
  let cashCompletedPaise = 0;
  let bankTransferCompletedPaise = 0;

  const methodTotals: Record<
    PaymentMethod,
    {
      completedCount: number;
      completedAmountPaise: number;
      reversedCount: number;
      reversedAmountPaise: number;
    }
  > = {
    cash: {
      completedCount: 0,
      completedAmountPaise: 0,
      reversedCount: 0,
      reversedAmountPaise: 0,
    },
    bank_transfer: {
      completedCount: 0,
      completedAmountPaise: 0,
      reversedCount: 0,
      reversedAmountPaise: 0,
    },
  };

  for (const row of byMethodStatusAgg) {
    const bucket = methodTotals[row._id.method];
    if (row._id.status === 'completed') {
      completedCount += row.count;
      completedAmountPaise += row.amountPaise;
      bucket.completedCount += row.count;
      bucket.completedAmountPaise += row.amountPaise;
      if (row._id.method === 'cash') cashCompletedPaise += row.amountPaise;
      if (row._id.method === 'bank_transfer') bankTransferCompletedPaise += row.amountPaise;
    } else {
      reversedCount += row.count;
      reversedAmountPaise += row.amountPaise;
      bucket.reversedCount += row.count;
      bucket.reversedAmountPaise += row.amountPaise;
    }
  }

  const rows: PaymentReportRow[] = paymentDocs.map((doc) => {
    const populatedFarmer =
      doc.farmer && typeof doc.farmer === 'object' && 'farmerCode' in doc.farmer
        ? (doc.farmer as unknown as { _id: Types.ObjectId; farmerCode: string; name: string })
        : null;

    return {
      id: String(doc._id),
      paymentNumber: doc.paymentNumber,
      paymentDate: formatUtcDateKey(doc.paymentDate),
      farmerId: populatedFarmer ? String(populatedFarmer._id) : String(doc.farmer),
      farmerCode: populatedFarmer?.farmerCode ?? '—',
      farmerName: populatedFarmer?.name ?? 'Unknown Farmer',
      method: doc.method,
      ...(doc.referenceNumber ? { referenceNumber: doc.referenceNumber } : {}),
      amountPaise: doc.amountPaise,
      status: doc.status,
      ...(doc.reversalReason ? { reversalReason: doc.reversalReason } : {}),
      ...(doc.notes ? { notes: doc.notes } : {}),
    };
  });

  return {
    filters: {
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
      method: query.method,
      status: query.status,
      farmerId: query.farmerId ?? null,
    },
    summary: {
      totalEntries: completedCount + reversedCount,
      completedCount,
      reversedCount,
      completedAmountPaise,
      reversedAmountPaise,
      cashCompletedPaise,
      bankTransferCompletedPaise,
    },
    byMethod: (['cash', 'bank_transfer'] as PaymentMethod[]).map((method) => ({
      method,
      ...methodTotals[method],
    })),
    dailyTrend: dailyAgg.map((d) => ({
      date: d._id,
      completedCount: d.completedCount,
      completedAmountPaise: d.completedAmountPaise,
      reversedCount: d.reversedCount,
      reversedAmountPaise: d.reversedAmountPaise,
    })),
    rows,
  };
}

export interface PendingPaymentReportResult {
  filters: {
    search: string | null;
    farmerStatus: 'all' | (typeof FARMER_STATUSES)[number];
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

export async function getPendingPaymentReport(
  dairyId: Types.ObjectId,
  query: PendingPaymentReportQuery,
  role: UserRole = 'admin'
): Promise<PendingPaymentReportResult> {
  assertReportAccess(role, 'pending-payments');

  const ledger = await getFarmerLedger(dairyId, {
    ...(query.search ? { search: query.search } : {}),
    farmerStatus: query.farmerStatus,
    balanceStatus: query.onlyPending ? 'pending' : 'all',
  });

  return {
    filters: {
      search: query.search ?? null,
      farmerStatus: query.farmerStatus,
      onlyPending: query.onlyPending,
    },
    summary: {
      farmersCount: ledger.items.length,
      farmersWithDuesCount: ledger.totals.farmersWithPendingCount,
      totalEarnedPaise: ledger.totals.totalEarnedPaise,
      totalPaidPaise: ledger.totals.totalPaidPaise,
      totalPendingPaise: ledger.totals.totalPendingPaise,
    },
    rows: ledger.items.map((item) => ({
      farmerId: item.farmerId,
      farmerCode: item.farmerCode,
      farmerName: item.name,
      villageOrAddress: item.villageOrAddress,
      status: item.status,
      totalEarnedPaise: item.totalEarnedPaise,
      totalPaidPaise: item.totalPaidPaise,
      pendingBalancePaise: item.pendingBalancePaise,
      completedPaymentsCount: item.completedPaymentsCount,
      ...(item.lastPaymentDate ? { lastPaymentDate: item.lastPaymentDate } : {}),
    })),
  };
}

export async function exportReportCsv(
  dairyId: Types.ObjectId,
  role: UserRole,
  reportType: ReportType,
  rawQuery: Record<string, unknown>
): Promise<{ filename: string; csv: string }> {
  assertReportAccess(role, reportType);

  const dateStamp = formatUtcDateKey(normalizeUtcDateKey(new Date()));
  const filename = `${reportType}-${dateStamp}.csv`;

  switch (reportType) {
    case 'daily-collections': {
      const parsed = collectionReportQuerySchema.parse(rawQuery);
      const report = await getDailyCollectionReport(dairyId, parsed);
      const csv = buildCsv<PeriodCollectionRow>(
        [
          { header: 'Date', getValue: (r) => r.period },
          { header: 'Entries', getValue: (r) => r.entryCount },
          { header: 'Morning (L)', getValue: (r) => centilitresToLitresString(r.morningCentilitres) },
          { header: 'Evening (L)', getValue: (r) => centilitresToLitresString(r.eveningCentilitres) },
          { header: 'Cow (L)', getValue: (r) => centilitresToLitresString(r.cowCentilitres) },
          { header: 'Buffalo (L)', getValue: (r) => centilitresToLitresString(r.buffaloCentilitres) },
          { header: 'Total Litres (L)', getValue: (r) => centilitresToLitresString(r.totalCentilitres) },
          { header: 'Avg Rate (INR/L)', getValue: (r) => paiseToRupeesString(r.avgRatePaise) },
          { header: 'Total Amount (INR)', getValue: (r) => paiseToRupeesString(r.totalAmountPaise) },
        ],
        report.rows
      );
      return { filename, csv };
    }

    case 'monthly-collections': {
      const parsed = collectionReportQuerySchema.parse(rawQuery);
      const report = await getMonthlyCollectionReport(dairyId, parsed);
      const csv = buildCsv<PeriodCollectionRow>(
        [
          { header: 'Month', getValue: (r) => r.period },
          { header: 'Entries', getValue: (r) => r.entryCount },
          { header: 'Morning (L)', getValue: (r) => centilitresToLitresString(r.morningCentilitres) },
          { header: 'Evening (L)', getValue: (r) => centilitresToLitresString(r.eveningCentilitres) },
          { header: 'Cow (L)', getValue: (r) => centilitresToLitresString(r.cowCentilitres) },
          { header: 'Buffalo (L)', getValue: (r) => centilitresToLitresString(r.buffaloCentilitres) },
          { header: 'Total Litres (L)', getValue: (r) => centilitresToLitresString(r.totalCentilitres) },
          { header: 'Avg Rate (INR/L)', getValue: (r) => paiseToRupeesString(r.avgRatePaise) },
          { header: 'Total Amount (INR)', getValue: (r) => paiseToRupeesString(r.totalAmountPaise) },
        ],
        report.rows
      );
      return { filename, csv };
    }

    case 'farmer-wise-collections': {
      const parsed = farmerCollectionReportQuerySchema.parse(rawQuery);
      const report = await getFarmerWiseCollectionReport(dairyId, parsed);
      const csv = buildCsv<FarmerCollectionReportRow>(
        [
          { header: 'Farmer Code', getValue: (r) => r.farmerCode },
          { header: 'Farmer Name', getValue: (r) => r.farmerName },
          { header: 'Village / Address', getValue: (r) => r.villageOrAddress },
          { header: 'Status', getValue: (r) => r.status },
          { header: 'Entries', getValue: (r) => r.entryCount },
          { header: 'Cow (L)', getValue: (r) => centilitresToLitresString(r.cowCentilitres) },
          { header: 'Buffalo (L)', getValue: (r) => centilitresToLitresString(r.buffaloCentilitres) },
          { header: 'Total Litres (L)', getValue: (r) => centilitresToLitresString(r.totalCentilitres) },
          { header: 'Weighted Fat (%)', getValue: (r) => tenthsToPercentString(r.weightedFatTenths) },
          { header: 'Weighted SNF (%)', getValue: (r) => tenthsToPercentString(r.weightedSnfTenths) },
          { header: 'Avg Rate (INR/L)', getValue: (r) => paiseToRupeesString(r.avgRatePaise) },
          { header: 'Total Amount (INR)', getValue: (r) => paiseToRupeesString(r.totalAmountPaise) },
        ],
        report.rows
      );
      return { filename, csv };
    }

    case 'cow-vs-buffalo': {
      const parsed = cowVsBuffaloReportQuerySchema.parse(rawQuery);
      const report = await getCowVsBuffaloReport(dairyId, parsed);
      const csv = buildCsv<CowVsBuffaloComparisonItem>(
        [
          { header: 'Milk Type', getValue: (r) => r.milkType },
          { header: 'Entries', getValue: (r) => r.entryCount },
          { header: 'Total Litres (L)', getValue: (r) => centilitresToLitresString(r.totalCentilitres) },
          {
            header: 'Volume Share (%)',
            getValue: (r) => paiseToRupeesString(r.volumeShareBasisPoints),
          },
          {
            header: 'Amount Share (%)',
            getValue: (r) => paiseToRupeesString(r.amountShareBasisPoints),
          },
          { header: 'Weighted Fat (%)', getValue: (r) => tenthsToPercentString(r.avgFatTenths) },
          { header: 'Weighted SNF (%)', getValue: (r) => tenthsToPercentString(r.avgSnfTenths) },
          { header: 'Avg Rate (INR/L)', getValue: (r) => paiseToRupeesString(r.avgRatePaise) },
          { header: 'Total Amount (INR)', getValue: (r) => paiseToRupeesString(r.totalAmountPaise) },
        ],
        report.comparison
      );
      return { filename, csv };
    }

    case 'milk-quality': {
      const parsed = milkQualityReportQuerySchema.parse(rawQuery);
      const report = await getMilkQualityReport(dairyId, parsed);
      const csv = buildCsv<(typeof report.dailyTrend)[number]>(
        [
          { header: 'Date', getValue: (r) => r.date },
          { header: 'Milk Type', getValue: (r) => r.milkType },
          { header: 'Entries', getValue: (r) => r.entryCount },
          { header: 'Total Litres (L)', getValue: (r) => centilitresToLitresString(r.totalCentilitres) },
          { header: 'Avg Fat (%)', getValue: (r) => tenthsToPercentString(r.avgFatTenths) },
          { header: 'Min Fat (%)', getValue: (r) => tenthsToPercentString(r.minFatTenths) },
          { header: 'Max Fat (%)', getValue: (r) => tenthsToPercentString(r.maxFatTenths) },
          { header: 'Avg SNF (%)', getValue: (r) => tenthsToPercentString(r.avgSnfTenths) },
          { header: 'Min SNF (%)', getValue: (r) => tenthsToPercentString(r.minSnfTenths) },
          { header: 'Max SNF (%)', getValue: (r) => tenthsToPercentString(r.maxSnfTenths) },
        ],
        report.dailyTrend
      );
      return { filename, csv };
    }

    case 'payments': {
      const parsed = paymentReportQuerySchema.parse(rawQuery);
      const report = await getPaymentReport(dairyId, parsed, role);
      const csv = buildCsv<PaymentReportRow>(
        [
          { header: 'Payment #', getValue: (r) => r.paymentNumber },
          { header: 'Payment Date', getValue: (r) => r.paymentDate },
          { header: 'Farmer Code', getValue: (r) => r.farmerCode },
          { header: 'Farmer Name', getValue: (r) => r.farmerName },
          { header: 'Method', getValue: (r) => r.method },
          { header: 'Reference Number', getValue: (r) => r.referenceNumber ?? '' },
          { header: 'Amount (INR)', getValue: (r) => paiseToRupeesString(r.amountPaise) },
          { header: 'Status', getValue: (r) => r.status },
          { header: 'Reversal Reason', getValue: (r) => r.reversalReason ?? '' },
          { header: 'Notes', getValue: (r) => r.notes ?? '' },
        ],
        report.rows
      );
      return { filename, csv };
    }

    case 'pending-payments': {
      const parsed = pendingPaymentReportQuerySchema.parse(rawQuery);
      const report = await getPendingPaymentReport(dairyId, parsed, role);
      const csv = buildCsv<(typeof report.rows)[number]>(
        [
          { header: 'Farmer Code', getValue: (r) => r.farmerCode },
          { header: 'Farmer Name', getValue: (r) => r.farmerName },
          { header: 'Village / Address', getValue: (r) => r.villageOrAddress },
          { header: 'Farmer Status', getValue: (r) => r.status },
          { header: 'Total Earned (INR)', getValue: (r) => paiseToRupeesString(r.totalEarnedPaise) },
          { header: 'Total Paid (INR)', getValue: (r) => paiseToRupeesString(r.totalPaidPaise) },
          {
            header: 'Pending Balance (INR)',
            getValue: (r) => paiseToRupeesString(r.pendingBalancePaise),
          },
          { header: 'Completed Payments', getValue: (r) => r.completedPaymentsCount },
          { header: 'Last Payment Date', getValue: (r) => r.lastPaymentDate ?? '' },
        ],
        report.rows
      );
      return { filename, csv };
    }
  }
}
