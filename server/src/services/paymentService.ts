import mongoose, { ClientSession, FilterQuery, Types } from 'mongoose';
import { supportsTransactions } from '../config/database';
import {
  CollectionSession,
  CollectionStatus,
  FarmerStatus,
  MilkType,
  PaymentMethod,
  PaymentStatus,
  UserRole,
} from '../constants';
import {
  DairySettings,
  Farmer,
  IFarmerDocument,
  IPaymentDocument,
  MilkCollection,
  Payment,
} from '../models';
import { ApiError } from '../utils/ApiError';
import { PaginationMeta } from '../utils/ApiResponse';
import { formatUtcDateKey, normalizeUtcDateKey } from '../utils/date';
import { paiseToRupeesString } from '../utils/money';
import { buildPaginationMeta, parsePagination } from '../utils/pagination';
import {
  CreatePaymentBody,
  LedgerSummaryQuery,
  ListPaymentsQuery,
} from '../validators/paymentValidator';

export interface FarmerBalanceSnapshot {
  totalEarnedPaise: number;
  totalPaidPaise: number;
  pendingBalancePaise: number;
}

export interface PaymentAuditEntryDto {
  action: string;
  actorId: string;
  actorRole: UserRole;
  timestamp: Date;
  reason?: string;
  changes?: Record<string, unknown>;
}

export interface PaymentDto {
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
  reversedAt?: Date;
  recordedBy: string;
  auditLog: PaymentAuditEntryDto[];
  createdAt: Date;
  updatedAt: Date;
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

export interface MonthlyStatementResult {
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
  payments: PaymentDto[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function runWithOptionalTransaction<T>(
  operation: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  const canUseTransactions = await supportsTransactions();
  if (!canUseTransactions) {
    return operation(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function computeFarmerBalancePaise(
  dairyId: Types.ObjectId,
  farmerId: Types.ObjectId,
  session: ClientSession | null = null
): Promise<FarmerBalanceSnapshot> {
  const collectionAgg = MilkCollection.aggregate<{ totalEarnedPaise: number }>([
    { $match: { dairyId, farmer: farmerId, status: 'recorded' } },
    { $group: { _id: null, totalEarnedPaise: { $sum: '$totalAmountPaise' } } },
  ]);
  const paymentAgg = Payment.aggregate<{ totalPaidPaise: number }>([
    { $match: { dairyId, farmer: farmerId, status: 'completed' } },
    { $group: { _id: null, totalPaidPaise: { $sum: '$amountPaise' } } },
  ]);

  if (session) {
    collectionAgg.session(session);
    paymentAgg.session(session);
  }

  const [earnedRows, paidRows] = await Promise.all([collectionAgg, paymentAgg]);
  const totalEarnedPaise = earnedRows[0]?.totalEarnedPaise ?? 0;
  const totalPaidPaise = paidRows[0]?.totalPaidPaise ?? 0;

  return {
    totalEarnedPaise,
    totalPaidPaise,
    pendingBalancePaise: totalEarnedPaise - totalPaidPaise,
  };
}

async function generateNextPaymentNumber(
  dairyId: Types.ObjectId,
  session: ClientSession | null = null
): Promise<string> {
  const query = Payment.find({
    dairyId,
    paymentNumber: { $regex: /^PAY-\d+$/ },
  })
    .select('paymentNumber')
    .lean();

  if (session) {
    query.session(session);
  }

  const docs = await query;
  let maxNum = 0;
  for (const d of docs) {
    const num = Number(d.paymentNumber.slice(4));
    if (Number.isInteger(num) && num > maxNum) {
      maxNum = num;
    }
  }

  return `PAY-${String(maxNum + 1).padStart(4, '0')}`;
}

function serializePayment(
  doc: IPaymentDocument,
  farmerMeta?: Pick<IFarmerDocument, 'farmerCode' | 'name'> | null
): PaymentDto {
  const populatedFarmer =
    doc.farmer && typeof doc.farmer === 'object' && 'farmerCode' in doc.farmer
      ? (doc.farmer as unknown as { _id: Types.ObjectId; farmerCode: string; name: string })
      : null;

  const farmerId = populatedFarmer ? String(populatedFarmer._id) : String(doc.farmer);
  const farmerCode = populatedFarmer?.farmerCode ?? farmerMeta?.farmerCode;
  const farmerName = populatedFarmer?.name ?? farmerMeta?.name;

  return {
    id: String(doc._id),
    dairyId: String(doc.dairyId),
    paymentNumber: doc.paymentNumber,
    idempotencyKey: doc.idempotencyKey,
    farmerId,
    ...(farmerCode ? { farmerCode } : {}),
    ...(farmerName ? { farmerName } : {}),
    amountPaise: doc.amountPaise,
    paymentDate: formatUtcDateKey(doc.paymentDate),
    method: doc.method,
    ...(doc.referenceNumber ? { referenceNumber: doc.referenceNumber } : {}),
    ...(doc.periodFrom ? { periodFrom: formatUtcDateKey(doc.periodFrom) } : {}),
    ...(doc.periodTo ? { periodTo: formatUtcDateKey(doc.periodTo) } : {}),
    ...(doc.notes ? { notes: doc.notes } : {}),
    status: doc.status,
    ...(doc.reversalReason ? { reversalReason: doc.reversalReason } : {}),
    ...(doc.reversedBy ? { reversedBy: String(doc.reversedBy) } : {}),
    ...(doc.reversedAt ? { reversedAt: doc.reversedAt } : {}),
    recordedBy: String(doc.recordedBy),
    auditLog: (doc.auditLog ?? []).map((entry) => ({
      action: entry.action,
      actorId: String(entry.actorId),
      actorRole: entry.actorRole,
      timestamp: entry.timestamp,
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(entry.changes ? { changes: entry.changes } : {}),
    })),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function assertIdempotentMatch(existing: IPaymentDocument, input: CreatePaymentBody): void {
  const matches =
    String(existing.farmer) === input.farmerId &&
    existing.amountPaise === input.amount &&
    existing.method === input.method &&
    formatUtcDateKey(existing.paymentDate) === input.paymentDate &&
    (existing.referenceNumber ?? undefined) === input.referenceNumber;

  if (!matches) {
    throw ApiError.conflict(
      'Idempotency key has already been used for a different payment request',
      'IDEMPOTENCY_KEY_MISMATCH'
    );
  }
}

export async function createPayment(
  dairyId: Types.ObjectId,
  actorId: Types.ObjectId,
  actorRole: UserRole,
  input: CreatePaymentBody
): Promise<{
  payment: PaymentDto;
  farmerLedger: FarmerBalanceSnapshot;
  idempotentReplay: boolean;
}> {
  const farmerObjId = new Types.ObjectId(input.farmerId);
  const paymentDate = normalizeUtcDateKey(input.paymentDate);

  // Fast pre-check for idempotent replay before entering transaction
  const preExisting = await Payment.findOne({
    dairyId,
    idempotencyKey: input.idempotencyKey,
  });

  if (preExisting) {
    assertIdempotentMatch(preExisting, input);
    const [farmerDoc, ledger] = await Promise.all([
      Farmer.findOne({ _id: preExisting.farmer, dairyId }).select('farmerCode name').lean(),
      computeFarmerBalancePaise(dairyId, preExisting.farmer),
    ]);
    return {
      payment: serializePayment(preExisting, farmerDoc),
      farmerLedger: ledger,
      idempotentReplay: true,
    };
  }

  const farmer = await Farmer.findOne({ _id: farmerObjId, dairyId })
    .select('farmerCode name status')
    .lean();

  if (!farmer) {
    throw ApiError.notFound('Farmer not found', 'FARMER_NOT_FOUND');
  }

  try {
    return await runWithOptionalTransaction(async (session) => {
      const existingInTx = await Payment.findOne({
        dairyId,
        idempotencyKey: input.idempotencyKey,
      }).session(session);

      if (existingInTx) {
        assertIdempotentMatch(existingInTx, input);
        const ledger = await computeFarmerBalancePaise(dairyId, farmerObjId, session);
        return {
          payment: serializePayment(existingInTx, farmer),
          farmerLedger: ledger,
          idempotentReplay: true,
        };
      }

      const [dairySettings, balance] = await Promise.all([
        DairySettings.findById(dairyId).select('allowOverpayment currencySymbol').session(session).lean(),
        computeFarmerBalancePaise(dairyId, farmerObjId, session),
      ]);

      const allowOverpayment = dairySettings?.allowOverpayment ?? false;
      const symbol = dairySettings?.currencySymbol ?? '₹';

      if (!allowOverpayment && input.amount > balance.pendingBalancePaise) {
        const pendingFormatted = `${symbol}${paiseToRupeesString(
          Math.max(0, balance.pendingBalancePaise)
        )}`;
        throw ApiError.unprocessable(
          `Payment amount exceeds farmer pending balance (${pendingFormatted}).`,
          [
            {
              field: 'amount',
              message: `Maximum payable balance is ${pendingFormatted}`,
            },
          ],
          'OVERPAYMENT_NOT_ALLOWED'
        );
      }

      const paymentNumber = await generateNextPaymentNumber(dairyId, session);

      const docs = await Payment.create(
        [
          {
            dairyId,
            paymentNumber,
            idempotencyKey: input.idempotencyKey,
            farmer: farmerObjId,
            amountPaise: input.amount,
            paymentDate,
            method: input.method,
            ...(input.referenceNumber ? { referenceNumber: input.referenceNumber } : {}),
            ...(input.periodFrom ? { periodFrom: normalizeUtcDateKey(input.periodFrom) } : {}),
            ...(input.periodTo ? { periodTo: normalizeUtcDateKey(input.periodTo) } : {}),
            ...(input.notes ? { notes: input.notes } : {}),
            status: 'completed',
            auditLog: [
              {
                action: 'created',
                actorId,
                actorRole,
                timestamp: new Date(),
              },
            ],
            recordedBy: actorId,
          },
        ],
        session ? { session } : undefined
      );

      const created = docs[0];
      if (!created) {
        throw new ApiError(500, 'Failed to persist payment record', 'PAYMENT_CREATE_FAILED');
      }
      const updatedPaid = balance.totalPaidPaise + input.amount;

      return {
        payment: serializePayment(created, farmer),
        farmerLedger: {
          totalEarnedPaise: balance.totalEarnedPaise,
          totalPaidPaise: updatedPaid,
          pendingBalancePaise: balance.totalEarnedPaise - updatedPaid,
        },
        idempotentReplay: false,
      };
    });
  } catch (err: unknown) {
    // Handle rare concurrent E11000 race on idempotencyKey gracefully
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      const concurrentExisting = await Payment.findOne({
        dairyId,
        idempotencyKey: input.idempotencyKey,
      });
      if (concurrentExisting) {
        assertIdempotentMatch(concurrentExisting, input);
        const ledger = await computeFarmerBalancePaise(dairyId, farmerObjId);
        return {
          payment: serializePayment(concurrentExisting, farmer),
          farmerLedger: ledger,
          idempotentReplay: true,
        };
      }
    }
    throw err;
  }
}

export async function reversePayment(
  dairyId: Types.ObjectId,
  actorId: Types.ObjectId,
  actorRole: UserRole,
  paymentId: string,
  reversalReason: string
): Promise<{
  payment: PaymentDto;
  farmerLedger: FarmerBalanceSnapshot;
}> {
  return runWithOptionalTransaction(async (session) => {
    const existing = await Payment.findOne({ _id: paymentId, dairyId }).session(session);
    if (!existing) {
      throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');
    }

    if (existing.status === 'reversed') {
      throw ApiError.conflict('Payment has already been reversed', 'PAYMENT_ALREADY_REVERSED');
    }

    const updated = await Payment.findOneAndUpdate(
      { _id: paymentId, dairyId, status: 'completed' },
      {
        $set: {
          status: 'reversed',
          reversalReason,
          reversedBy: actorId,
          reversedAt: new Date(),
        },
        $push: {
          auditLog: {
            action: 'reversed',
            actorId,
            actorRole,
            timestamp: new Date(),
            reason: reversalReason,
            changes: {
              previousStatus: 'completed',
              nextStatus: 'reversed',
              amountPaise: existing.amountPaise,
            },
          },
        },
      },
      { new: true, runValidators: true, session: session ?? undefined }
    );

    if (!updated) {
      throw ApiError.conflict('Payment has already been reversed', 'PAYMENT_ALREADY_REVERSED');
    }

    const [farmer, ledger] = await Promise.all([
      Farmer.findOne({ _id: updated.farmer, dairyId }).select('farmerCode name').session(session).lean(),
      computeFarmerBalancePaise(dairyId, updated.farmer, session),
    ]);

    return {
      payment: serializePayment(updated, farmer),
      farmerLedger: ledger,
    };
  });
}

export async function listPayments(
  dairyId: Types.ObjectId,
  query: ListPaymentsQuery
): Promise<{
  items: PaymentDto[];
  summary: {
    completedCount: number;
    reversedCount: number;
    completedAmountPaise: number;
    reversedAmountPaise: number;
  };
  meta: PaginationMeta;
}> {
  const { page, limit, skip } = parsePagination(query.page, query.limit, 10, 50);

  const filter: FilterQuery<IPaymentDocument> = { dairyId };

  if (query.farmerId) {
    filter.farmer = new Types.ObjectId(query.farmerId);
  }
  if (query.status !== 'all') {
    filter.status = query.status;
  }
  if (query.method !== 'all') {
    filter.method = query.method;
  }
  if (query.dateFrom || query.dateTo) {
    filter.paymentDate = {};
    if (query.dateFrom) {
      filter.paymentDate.$gte = normalizeUtcDateKey(query.dateFrom);
    }
    if (query.dateTo) {
      filter.paymentDate.$lte = normalizeUtcDateKey(query.dateTo);
    }
  }

  const [docs, total, summaryAgg] = await Promise.all([
    Payment.find(filter)
      .populate('farmer', 'farmerCode name')
      .sort({ paymentDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
    Payment.aggregate<{
      _id: PaymentStatus;
      count: number;
      amountPaise: number;
    }>([
      { $match: filter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          amountPaise: { $sum: '$amountPaise' },
        },
      },
    ]),
  ]);

  let completedCount = 0;
  let reversedCount = 0;
  let completedAmountPaise = 0;
  let reversedAmountPaise = 0;

  for (const row of summaryAgg) {
    if (row._id === 'completed') {
      completedCount = row.count;
      completedAmountPaise = row.amountPaise;
    } else if (row._id === 'reversed') {
      reversedCount = row.count;
      reversedAmountPaise = row.amountPaise;
    }
  }

  return {
    items: docs.map((d) => serializePayment(d)),
    summary: {
      completedCount,
      reversedCount,
      completedAmountPaise,
      reversedAmountPaise,
    },
    meta: buildPaginationMeta(page, limit, total),
  };
}

export async function getPaymentById(
  dairyId: Types.ObjectId,
  paymentId: string
): Promise<PaymentDto> {
  const doc = await Payment.findOne({ _id: paymentId, dairyId }).populate(
    'farmer',
    'farmerCode name'
  );
  if (!doc) {
    throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');
  }

  return serializePayment(doc);
}

export async function getFarmerLedger(
  dairyId: Types.ObjectId,
  query: LedgerSummaryQuery
): Promise<FarmerLedgerSummary> {
  const farmerFilter: FilterQuery<IFarmerDocument> = { dairyId };

  if (query.farmerStatus !== 'all') {
    farmerFilter.status = query.farmerStatus;
  }

  if (query.search && query.search.length > 0) {
    const safeRegex = new RegExp(escapeRegex(query.search), 'i');
    farmerFilter.$or = [
      { name: safeRegex },
      { farmerCode: safeRegex },
      { phone: safeRegex },
      { villageOrAddress: safeRegex },
    ];
  }

  const [farmers, earnedAgg, paidAgg] = await Promise.all([
    Farmer.find(farmerFilter)
      .select('farmerCode name villageOrAddress status milkTypes')
      .sort({ farmerCode: 1 })
      .lean(),
    MilkCollection.aggregate<{ _id: Types.ObjectId; totalEarnedPaise: number }>([
      { $match: { dairyId, status: 'recorded' } },
      { $group: { _id: '$farmer', totalEarnedPaise: { $sum: '$totalAmountPaise' } } },
    ]),
    Payment.aggregate<{
      _id: Types.ObjectId;
      totalPaidPaise: number;
      completedPaymentsCount: number;
      lastPaymentDate: Date;
    }>([
      { $match: { dairyId, status: 'completed' } },
      {
        $group: {
          _id: '$farmer',
          totalPaidPaise: { $sum: '$amountPaise' },
          completedPaymentsCount: { $sum: 1 },
          lastPaymentDate: { $max: '$paymentDate' },
        },
      },
    ]),
  ]);

  const earnedByFarmer = new Map(earnedAgg.map((r) => [String(r._id), r.totalEarnedPaise]));
  const paidByFarmer = new Map(paidAgg.map((r) => [String(r._id), r]));

  const allItems: FarmerLedgerItem[] = farmers.map((f) => {
    const idStr = String(f._id);
    const totalEarnedPaise = earnedByFarmer.get(idStr) ?? 0;
    const paidRow = paidByFarmer.get(idStr);
    const totalPaidPaise = paidRow?.totalPaidPaise ?? 0;
    const pendingBalancePaise = totalEarnedPaise - totalPaidPaise;

    return {
      farmerId: idStr,
      farmerCode: f.farmerCode,
      name: f.name,
      villageOrAddress: f.villageOrAddress,
      status: f.status,
      milkTypes: f.milkTypes,
      totalEarnedPaise,
      totalPaidPaise,
      pendingBalancePaise,
      completedPaymentsCount: paidRow?.completedPaymentsCount ?? 0,
      ...(paidRow?.lastPaymentDate
        ? { lastPaymentDate: formatUtcDateKey(paidRow.lastPaymentDate) }
        : {}),
    };
  });

  // Sort pending balances highest first, then by farmerCode
  allItems.sort((a, b) => {
    if (b.pendingBalancePaise !== a.pendingBalancePaise) {
      return b.pendingBalancePaise - a.pendingBalancePaise;
    }
    return a.farmerCode.localeCompare(b.farmerCode);
  });

  const filteredItems = allItems.filter((item) => {
    if (query.balanceStatus === 'pending') return item.pendingBalancePaise > 0;
    if (query.balanceStatus === 'settled') return item.pendingBalancePaise <= 0;
    return true;
  });

  let totalEarnedPaise = 0;
  let totalPaidPaise = 0;
  let totalPendingPaise = 0;
  let farmersWithPendingCount = 0;

  for (const item of filteredItems) {
    totalEarnedPaise += item.totalEarnedPaise;
    totalPaidPaise += item.totalPaidPaise;
    totalPendingPaise += item.pendingBalancePaise;
    if (item.pendingBalancePaise > 0) {
      farmersWithPendingCount += 1;
    }
  }

  return {
    items: filteredItems,
    totals: {
      totalEarnedPaise,
      totalPaidPaise,
      totalPendingPaise,
      farmersWithPendingCount,
    },
  };
}

export async function getFarmerMonthlyStatement(
  dairyId: Types.ObjectId,
  farmerId: string,
  monthInput?: string
): Promise<MonthlyStatementResult> {
  const monthStr = monthInput ?? formatUtcDateKey(normalizeUtcDateKey(new Date())).slice(0, 7);
  const parts = monthStr.split('-');
  const yearNum = Number(parts[0]);
  const monthNum = Number(parts[1]);

  const monthStart = new Date(Date.UTC(yearNum, monthNum - 1, 1));
  const nextMonthStart = new Date(Date.UTC(yearNum, monthNum, 1));

  const farmer = await Farmer.findOne({ _id: farmerId, dairyId })
    .select('farmerCode name villageOrAddress status milkTypes')
    .lean();

  if (!farmer) {
    throw ApiError.notFound('Farmer not found', 'FARMER_NOT_FOUND');
  }

  const farmerObjId = farmer._id as Types.ObjectId;

  const [
    priorEarnedAgg,
    priorPaidAgg,
    monthCollections,
    monthPayments,
    currentBalance,
  ] = await Promise.all([
    MilkCollection.aggregate<{ totalPaise: number }>([
      {
        $match: {
          dairyId,
          farmer: farmerObjId,
          status: 'recorded',
          collectionDate: { $lt: monthStart },
        },
      },
      { $group: { _id: null, totalPaise: { $sum: '$totalAmountPaise' } } },
    ]),
    Payment.aggregate<{ totalPaise: number }>([
      {
        $match: {
          dairyId,
          farmer: farmerObjId,
          status: 'completed',
          paymentDate: { $lt: monthStart },
        },
      },
      { $group: { _id: null, totalPaise: { $sum: '$amountPaise' } } },
    ]),
    MilkCollection.find({
      dairyId,
      farmer: farmerObjId,
      collectionDate: { $gte: monthStart, $lt: nextMonthStart },
    })
      .sort({ collectionDate: 1, session: 1 })
      .lean(),
    Payment.find({
      dairyId,
      farmer: farmerObjId,
      paymentDate: { $gte: monthStart, $lt: nextMonthStart },
    }).sort({ paymentDate: 1, createdAt: 1 }),
    computeFarmerBalancePaise(dairyId, farmerObjId),
  ]);

  const priorEarned = priorEarnedAgg[0]?.totalPaise ?? 0;
  const priorPaid = priorPaidAgg[0]?.totalPaise ?? 0;
  const openingBalancePaise = priorEarned - priorPaid;

  let monthEarnedPaise = 0;
  let monthTotalCentilitres = 0;
  let recordedCollectionsCount = 0;

  for (const col of monthCollections) {
    if (col.status === 'recorded') {
      monthEarnedPaise += col.totalAmountPaise;
      monthTotalCentilitres += col.quantityCentilitres;
      recordedCollectionsCount += 1;
    }
  }

  let monthCompletedPaidPaise = 0;
  let monthReversedPaise = 0;
  let completedPaymentsCount = 0;
  let reversedPaymentsCount = 0;

  for (const pay of monthPayments) {
    if (pay.status === 'completed') {
      monthCompletedPaidPaise += pay.amountPaise;
      completedPaymentsCount += 1;
    } else if (pay.status === 'reversed') {
      monthReversedPaise += pay.amountPaise;
      reversedPaymentsCount += 1;
    }
  }

  const closingBalancePaise =
    openingBalancePaise + monthEarnedPaise - monthCompletedPaidPaise;

  return {
    month: monthStr,
    farmer: {
      id: String(farmer._id),
      farmerCode: farmer.farmerCode,
      name: farmer.name,
      villageOrAddress: farmer.villageOrAddress,
      status: farmer.status,
      milkTypes: farmer.milkTypes,
    },
    summary: {
      openingBalancePaise,
      monthEarnedPaise,
      monthTotalCentilitres,
      monthCompletedPaidPaise,
      monthReversedPaise,
      closingBalancePaise,
      currentPendingBalancePaise: currentBalance.pendingBalancePaise,
      recordedCollectionsCount,
      completedPaymentsCount,
      reversedPaymentsCount,
    },
    collections: monthCollections.map((c) => ({
      id: String(c._id),
      collectionDate: formatUtcDateKey(c.collectionDate),
      session: c.session,
      milkType: c.milkType,
      quantityCentilitres: c.quantityCentilitres,
      fatTenths: c.fatTenths,
      snfTenths: c.snfTenths,
      ratePerLitrePaise: c.ratePerLitrePaise,
      totalAmountPaise: c.totalAmountPaise,
      status: c.status,
    })),
    payments: monthPayments.map((p) => serializePayment(p, farmer)),
  };
}
