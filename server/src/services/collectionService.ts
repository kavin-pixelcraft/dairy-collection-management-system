import { FilterQuery, Types } from 'mongoose';
import { CollectionSession, CollectionStatus, MilkType, UserRole } from '../constants';
import {
  Farmer,
  IMilkCollectionDocument,
  IPricingSnapshot,
  MilkCollection,
  MilkRate,
} from '../models';
import { ApiError } from '../utils/ApiError';
import { PaginationMeta } from '../utils/ApiResponse';
import { formatUtcDateKey, normalizeUtcDateKey } from '../utils/date';
import { buildPaginationMeta, parsePagination } from '../utils/pagination';
import {
  CreateCollectionBody,
  ListCollectionsQuery,
  UpdateCollectionBody,
} from '../validators/collectionValidator';
import { calculateWithRateRule, quoteMilkCollection } from './rateCalculationService';

export interface MilkCollectionDto {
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
  pricingSnapshot: IPricingSnapshot;
  status: CollectionStatus;
  voidReason?: string;
  recordedBy: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CollectionListSummary {
  totalEntries: number;
  totalCentilitres: number;
  morningCentilitres: number;
  eveningCentilitres: number;
  totalAmountPaise: number;
}

export interface ActorContext {
  id: string;
  role: UserRole;
}

function serializeCollection(doc: IMilkCollectionDocument): MilkCollectionDto {
  return {
    id: String(doc._id),
    dairyId: String(doc.dairyId),
    farmerId: String(doc.farmer),
    farmerCode: doc.farmerCodeSnapshot,
    farmerName: doc.farmerNameSnapshot,
    collectionDate: formatUtcDateKey(doc.collectionDate),
    session: doc.session,
    milkType: doc.milkType,
    quantityCentilitres: doc.quantityCentilitres,
    fatTenths: doc.fatTenths,
    snfTenths: doc.snfTenths,
    ratePerLitrePaise: doc.ratePerLitrePaise,
    totalAmountPaise: doc.totalAmountPaise,
    rateRuleId: String(doc.rateRuleId),
    pricingSnapshot: doc.pricingSnapshot,
    status: doc.status,
    ...(doc.voidReason ? { voidReason: doc.voidReason } : {}),
    recordedBy: String(doc.recordedBy),
    ...(doc.updatedBy ? { updatedBy: String(doc.updatedBy) } : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function createCollection(
  dairyId: Types.ObjectId,
  actor: ActorContext,
  input: CreateCollectionBody
): Promise<MilkCollectionDto> {
  const farmer = await Farmer.findOne({ _id: input.farmerId, dairyId });
  if (!farmer) {
    throw ApiError.notFound('Farmer not found', 'FARMER_NOT_FOUND');
  }
  if (farmer.status !== 'active') {
    throw ApiError.unprocessable(
      `Farmer ${farmer.name} (${farmer.farmerCode}) is inactive and cannot record new milk collections.`,
      undefined,
      'FARMER_INACTIVE'
    );
  }

  const dateKey = normalizeUtcDateKey(input.collectionDate);

  const existing = await MilkCollection.findOne({
    dairyId,
    farmer: farmer._id,
    collectionDate: dateKey,
    session: input.session,
    milkType: input.milkType,
    status: 'recorded',
  })
    .select('_id')
    .lean();

  if (existing) {
    throw ApiError.conflict(
      `A ${input.session} ${input.milkType} collection already exists for ${farmer.name} on ${input.collectionDate}. Edit the existing entry instead.`,
      'DUPLICATE_COLLECTION',
      [{ field: 'existingId', message: String(existing._id) }]
    );
  }

  const quote = await quoteMilkCollection(dairyId, {
    milkType: input.milkType,
    collectionDate: dateKey,
    quantityCentilitres: input.quantityLitres,
    fatTenths: input.fatPercentage,
    snfTenths: input.snfPercentage,
  });

  const actorObjectId = new Types.ObjectId(actor.id);

  try {
    const created = await MilkCollection.create({
      dairyId,
      farmer: farmer._id,
      farmerCodeSnapshot: farmer.farmerCode,
      farmerNameSnapshot: farmer.name,
      collectionDate: dateKey,
      session: input.session,
      milkType: input.milkType,
      quantityCentilitres: input.quantityLitres,
      fatTenths: input.fatPercentage,
      snfTenths: input.snfPercentage,
      ratePerLitrePaise: quote.ratePerLitrePaise,
      totalAmountPaise: quote.totalAmountPaise,
      rateRuleId: quote.rateRule._id,
      pricingSnapshot: quote.pricingSnapshot,
      status: 'recorded',
      auditLog: [
        {
          action: 'created',
          actorId: actorObjectId,
          actorRole: actor.role,
          timestamp: new Date(),
        },
      ],
      recordedBy: actorObjectId,
    });

    return serializeCollection(created);
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      throw ApiError.conflict(
        `A ${input.session} ${input.milkType} collection already exists for ${farmer.name} on ${input.collectionDate}.`,
        'DUPLICATE_COLLECTION'
      );
    }
    throw err;
  }
}

export async function listCollections(
  dairyId: Types.ObjectId,
  query: ListCollectionsQuery
): Promise<{
  items: MilkCollectionDto[];
  meta: PaginationMeta;
  summary: CollectionListSummary;
}> {
  const { page, limit, skip } = parsePagination(query.page, query.limit, 10, 50);

  const filter: FilterQuery<IMilkCollectionDocument> = { dairyId };

  if (query.status !== 'all') {
    filter.status = query.status;
  }
  if (query.session !== 'all') {
    filter.session = query.session;
  }
  if (query.milkType !== 'all') {
    filter.milkType = query.milkType;
  }
  if (query.farmerId) {
    filter.farmer = new Types.ObjectId(query.farmerId);
  }
  if (query.dateFrom || query.dateTo) {
    filter.collectionDate = {};
    if (query.dateFrom) {
      filter.collectionDate.$gte = normalizeUtcDateKey(query.dateFrom);
    }
    if (query.dateTo) {
      filter.collectionDate.$lte = normalizeUtcDateKey(query.dateTo);
    }
  }

  // Summary totals always sum recorded (non-voided) entries matching the user's filters
  const summaryMatch: FilterQuery<IMilkCollectionDocument> = {
    ...filter,
    status: 'recorded',
  };

  const [docs, total, summaryAgg] = await Promise.all([
    MilkCollection.find(filter)
      .sort({ collectionDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    MilkCollection.countDocuments(filter),
    MilkCollection.aggregate<{
      totalEntries: number;
      totalCentilitres: number;
      morningCentilitres: number;
      eveningCentilitres: number;
      totalAmountPaise: number;
    }>([
      { $match: summaryMatch },
      {
        $group: {
          _id: null,
          totalEntries: { $sum: 1 },
          totalCentilitres: { $sum: '$quantityCentilitres' },
          morningCentilitres: {
            $sum: { $cond: [{ $eq: ['$session', 'morning'] }, '$quantityCentilitres', 0] },
          },
          eveningCentilitres: {
            $sum: { $cond: [{ $eq: ['$session', 'evening'] }, '$quantityCentilitres', 0] },
          },
          totalAmountPaise: { $sum: '$totalAmountPaise' },
        },
      },
    ]),
  ]);

  const agg = summaryAgg[0];

  return {
    items: docs.map(serializeCollection),
    meta: buildPaginationMeta(page, limit, total),
    summary: {
      totalEntries: agg?.totalEntries ?? 0,
      totalCentilitres: agg?.totalCentilitres ?? 0,
      morningCentilitres: agg?.morningCentilitres ?? 0,
      eveningCentilitres: agg?.eveningCentilitres ?? 0,
      totalAmountPaise: agg?.totalAmountPaise ?? 0,
    },
  };
}

export async function getCollectionById(
  dairyId: Types.ObjectId,
  collectionId: string
): Promise<MilkCollectionDto> {
  const doc = await MilkCollection.findOne({ _id: collectionId, dairyId });
  if (!doc) {
    throw ApiError.notFound('Milk collection record not found', 'COLLECTION_NOT_FOUND');
  }
  return serializeCollection(doc);
}

export async function updateCollection(
  dairyId: Types.ObjectId,
  actor: ActorContext,
  collectionId: string,
  input: UpdateCollectionBody
): Promise<MilkCollectionDto> {
  const doc = await MilkCollection.findOne({ _id: collectionId, dairyId });
  if (!doc) {
    throw ApiError.notFound('Milk collection record not found', 'COLLECTION_NOT_FOUND');
  }

  if (doc.status === 'voided') {
    throw ApiError.unprocessable(
      'Voided milk collection records cannot be edited',
      undefined,
      'COLLECTION_VOIDED'
    );
  }

  if (actor.role === 'operator') {
    const todayKey = formatUtcDateKey(normalizeUtcDateKey(new Date()));
    const recordDateKey = formatUtcDateKey(doc.collectionDate);
    if (String(doc.recordedBy) !== actor.id || recordDateKey !== todayKey) {
      throw ApiError.forbidden(
        'Operators can only edit their own milk collection entries recorded today',
        'EDIT_RESTRICTED'
      );
    }
  }

  const nextMilkType = input.milkType ?? doc.milkType;
  const nextQuantityCl = input.quantityLitres ?? doc.quantityCentilitres;
  const nextFatTenths = input.fatPercentage ?? doc.fatTenths;
  const nextSnfTenths = input.snfPercentage ?? doc.snfTenths;

  if (nextMilkType !== doc.milkType) {
    const dup = await MilkCollection.exists({
      _id: { $ne: doc._id },
      dairyId,
      farmer: doc.farmer,
      collectionDate: doc.collectionDate,
      session: doc.session,
      milkType: nextMilkType,
      status: 'recorded',
    });
    if (dup) {
      throw ApiError.conflict(
        `A ${doc.session} ${nextMilkType} collection already exists for this farmer on ${formatUtcDateKey(
          doc.collectionDate
        )}.`,
        'DUPLICATE_COLLECTION'
      );
    }
  }

  const previousValues = {
    milkType: doc.milkType,
    quantityCentilitres: doc.quantityCentilitres,
    fatTenths: doc.fatTenths,
    snfTenths: doc.snfTenths,
    ratePerLitrePaise: doc.ratePerLitrePaise,
    totalAmountPaise: doc.totalAmountPaise,
  };

  if (nextMilkType !== doc.milkType) {
    const quote = await quoteMilkCollection(dairyId, {
      milkType: nextMilkType,
      collectionDate: doc.collectionDate,
      quantityCentilitres: nextQuantityCl,
      fatTenths: nextFatTenths,
      snfTenths: nextSnfTenths,
    });
    doc.milkType = nextMilkType;
    doc.rateRuleId = quote.rateRule._id as Types.ObjectId;
    doc.pricingSnapshot = quote.pricingSnapshot;
    doc.ratePerLitrePaise = quote.ratePerLitrePaise;
    doc.totalAmountPaise = quote.totalAmountPaise;
  } else {
    // Preserve the collection's historical pricingSnapshot & rateRule bounds!
    const existingRule = await MilkRate.findById(doc.rateRuleId).lean();
    const boundsSource = existingRule ?? {
      milkType: doc.milkType,
      ...doc.pricingSnapshot,
      minFatTenths: 0,
      maxFatTenths: 200,
      minSnfTenths: 0,
      maxSnfTenths: 200,
    };
    const recalc = calculateWithRateRule(boundsSource, {
      quantityCentilitres: nextQuantityCl,
      fatTenths: nextFatTenths,
      snfTenths: nextSnfTenths,
    });
    doc.ratePerLitrePaise = recalc.ratePerLitrePaise;
    doc.totalAmountPaise = recalc.totalAmountPaise;
  }

  doc.quantityCentilitres = nextQuantityCl;
  doc.fatTenths = nextFatTenths;
  doc.snfTenths = nextSnfTenths;
  doc.updatedBy = new Types.ObjectId(actor.id);
  doc.auditLog.push({
    action: 'updated',
    actorId: new Types.ObjectId(actor.id),
    actorRole: actor.role,
    timestamp: new Date(),
    ...(input.reason ? { reason: input.reason } : {}),
    changes: {
      before: previousValues,
      after: {
        milkType: doc.milkType,
        quantityCentilitres: doc.quantityCentilitres,
        fatTenths: doc.fatTenths,
        snfTenths: doc.snfTenths,
        ratePerLitrePaise: doc.ratePerLitrePaise,
        totalAmountPaise: doc.totalAmountPaise,
      },
    },
  });

  await doc.save();
  return serializeCollection(doc);
}

export async function voidCollection(
  dairyId: Types.ObjectId,
  actor: ActorContext,
  collectionId: string,
  voidReason: string
): Promise<MilkCollectionDto> {
  const actorObjId = new Types.ObjectId(actor.id);
  const existing = await MilkCollection.findOne({ _id: collectionId, dairyId });

  if (!existing) {
    throw ApiError.notFound('Milk collection record not found', 'COLLECTION_NOT_FOUND');
  }
  if (existing.status === 'voided') {
    throw ApiError.unprocessable(
      'Milk collection record is already voided',
      undefined,
      'ALREADY_VOIDED'
    );
  }

  existing.status = 'voided';
  existing.voidReason = voidReason;
  existing.updatedBy = actorObjId;
  existing.auditLog.push({
    action: 'voided',
    actorId: actorObjId,
    actorRole: actor.role,
    timestamp: new Date(),
    reason: voidReason,
  });

  await existing.save();
  return serializeCollection(existing);
}
