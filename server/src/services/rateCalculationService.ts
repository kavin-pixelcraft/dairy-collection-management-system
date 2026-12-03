import { FilterQuery, Types } from 'mongoose';
import { DEFAULT_QUALITY_BOUNDS, MilkType } from '../constants';
import { IMilkRateDocument, IPricingSnapshot, MilkRate } from '../models';
import { ApiError } from '../utils/ApiError';
import { formatUtcDateKey, normalizeUtcDateKey } from '../utils/date';
import {
  calculateCollectionTotalPaise,
  calculateMilkRatePaise,
  tenthsToPercentString,
} from '../utils/money';
import { CreateMilkRateBody } from '../validators/rateValidator';

export type MilkRatePolicyStatus = 'active' | 'scheduled' | 'historical';

export interface MilkRateDto {
  id: string;
  dairyId: string;
  milkType: MilkType;
  effectiveFrom: string;
  isActive: boolean;
  policyStatus: MilkRatePolicyStatus;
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
  createdAt: Date;
}

export interface RateMatrixResult {
  milkType: MilkType;
  rateRule: MilkRateDto;
  fatLevelsTenths: number[];
  snfLevelsTenths: number[];
  cells: number[][];
}

export function resolveMilkRatePolicyStatus(
  rule: { id: string; isActive: boolean; effectiveFrom: string },
  activeRuleId: string | null | undefined,
  todayIso: string
): MilkRatePolicyStatus {
  if (!rule.isActive) {
    return 'historical';
  }
  if (rule.effectiveFrom > todayIso) {
    return 'scheduled';
  }
  if (activeRuleId && rule.id === activeRuleId) {
    return 'active';
  }
  return 'historical';
}

export function serializeMilkRate(
  doc: IMilkRateDocument,
  policyStatus?: MilkRatePolicyStatus
): MilkRateDto {
  const effectiveFrom = formatUtcDateKey(doc.effectiveFrom);
  const todayIso = formatUtcDateKey(normalizeUtcDateKey(new Date()));
  const computedStatus: MilkRatePolicyStatus =
    policyStatus ??
    (!doc.isActive
      ? 'historical'
      : effectiveFrom > todayIso
        ? 'scheduled'
        : 'active');

  return {
    id: String(doc._id),
    dairyId: String(doc.dairyId),
    milkType: doc.milkType,
    effectiveFrom,
    isActive: doc.isActive,
    policyStatus: computedStatus,
    baseRatePaise: doc.baseRatePaise,
    baseFatTenths: doc.baseFatTenths,
    baseSnfTenths: doc.baseSnfTenths,
    fatStepPaise: doc.fatStepPaise,
    snfStepPaise: doc.snfStepPaise,
    minFatTenths: doc.minFatTenths,
    maxFatTenths: doc.maxFatTenths,
    minSnfTenths: doc.minSnfTenths,
    maxSnfTenths: doc.maxSnfTenths,
    minRatePaise: doc.minRatePaise,
    createdBy: String(doc.createdBy),
    createdAt: doc.createdAt,
  };
}

export interface MilkQuoteInput {
  milkType: MilkType;
  collectionDate: Date;
  quantityCentilitres: number;
  fatTenths: number;
  snfTenths: number;
}

export interface MilkQuoteResult {
  rateRule: IMilkRateDocument;
  ratePerLitrePaise: number;
  totalAmountPaise: number;
  pricingSnapshot: IPricingSnapshot;
}

export async function getActiveRateRules(
  dairyId: Types.ObjectId,
  asOfDate: Date = normalizeUtcDateKey(new Date())
): Promise<{
  cow: IMilkRateDocument | null;
  buffalo: IMilkRateDocument | null;
}> {
  const findEffective = async (milkType: MilkType) => {
    const current = await MilkRate.findOne({
      dairyId,
      milkType,
      isActive: true,
      effectiveFrom: { $lte: asOfDate },
    }).sort({ effectiveFrom: -1, createdAt: -1 });
    if (current) return current;
    return MilkRate.findOne({ dairyId, milkType, isActive: true }).sort({
      effectiveFrom: 1,
      createdAt: -1,
    });
  };

  const [cow, buffalo] = await Promise.all([
    findEffective('cow'),
    findEffective('buffalo'),
  ]);

  return { cow, buffalo };
}

export async function getActiveRateForDate(
  dairyId: Types.ObjectId,
  milkType: MilkType,
  collectionDate: Date
): Promise<IMilkRateDocument> {
  let rule = await MilkRate.findOne({
    dairyId,
    milkType,
    isActive: true,
    effectiveFrom: { $lte: collectionDate },
  }).sort({ effectiveFrom: -1, createdAt: -1 });

  if (!rule) {
    rule = await MilkRate.findOne({
      dairyId,
      milkType,
      isActive: true,
    }).sort({ effectiveFrom: 1, createdAt: -1 });
  }

  if (!rule) {
    throw ApiError.unprocessable(
      `No active milk rate configured for ${milkType} milk. Configure or initialize milk rates first.`,
      undefined,
      'NO_ACTIVE_MILK_RATE'
    );
  }

  return rule;
}

export function calculateWithRateRule(
  rateRule: Pick<
    IMilkRateDocument,
    | 'milkType'
    | 'baseRatePaise'
    | 'baseFatTenths'
    | 'baseSnfTenths'
    | 'fatStepPaise'
    | 'snfStepPaise'
    | 'minFatTenths'
    | 'maxFatTenths'
    | 'minSnfTenths'
    | 'maxSnfTenths'
    | 'minRatePaise'
  >,
  input: {
    quantityCentilitres: number;
    fatTenths: number;
    snfTenths: number;
  }
): {
  ratePerLitrePaise: number;
  totalAmountPaise: number;
  pricingSnapshot: IPricingSnapshot;
} {
  if (input.fatTenths < rateRule.minFatTenths || input.fatTenths > rateRule.maxFatTenths) {
    throw ApiError.unprocessable(
      `Fat % for ${rateRule.milkType} milk must be between ${tenthsToPercentString(
        rateRule.minFatTenths
      )}% and ${tenthsToPercentString(rateRule.maxFatTenths)}%`,
      [
        {
          field: 'fatPercentage',
          message: `Allowed range: ${tenthsToPercentString(
            rateRule.minFatTenths
          )}% – ${tenthsToPercentString(rateRule.maxFatTenths)}%`,
        },
      ],
      'QUALITY_OUT_OF_BOUNDS'
    );
  }

  if (input.snfTenths < rateRule.minSnfTenths || input.snfTenths > rateRule.maxSnfTenths) {
    throw ApiError.unprocessable(
      `SNF % for ${rateRule.milkType} milk must be between ${tenthsToPercentString(
        rateRule.minSnfTenths
      )}% and ${tenthsToPercentString(rateRule.maxSnfTenths)}%`,
      [
        {
          field: 'snfPercentage',
          message: `Allowed range: ${tenthsToPercentString(
            rateRule.minSnfTenths
          )}% – ${tenthsToPercentString(rateRule.maxSnfTenths)}%`,
        },
      ],
      'QUALITY_OUT_OF_BOUNDS'
    );
  }

  const rateOutput = calculateMilkRatePaise({
    baseRatePaise: rateRule.baseRatePaise,
    baseFatTenths: rateRule.baseFatTenths,
    baseSnfTenths: rateRule.baseSnfTenths,
    fatStepPaise: rateRule.fatStepPaise,
    snfStepPaise: rateRule.snfStepPaise,
    minRatePaise: rateRule.minRatePaise,
    fatTenths: input.fatTenths,
    snfTenths: input.snfTenths,
  });

  const totalAmountPaise = calculateCollectionTotalPaise(
    input.quantityCentilitres,
    rateOutput.effectiveRatePaise
  );

  return {
    ratePerLitrePaise: rateOutput.effectiveRatePaise,
    totalAmountPaise,
    pricingSnapshot: {
      baseRatePaise: rateRule.baseRatePaise,
      baseFatTenths: rateRule.baseFatTenths,
      baseSnfTenths: rateRule.baseSnfTenths,
      fatStepPaise: rateRule.fatStepPaise,
      snfStepPaise: rateRule.snfStepPaise,
      minRatePaise: rateRule.minRatePaise,
    },
  };
}

export async function quoteMilkCollection(
  dairyId: Types.ObjectId,
  input: MilkQuoteInput
): Promise<MilkQuoteResult> {
  const rateRule = await getActiveRateForDate(dairyId, input.milkType, input.collectionDate);
  const calc = calculateWithRateRule(rateRule, {
    quantityCentilitres: input.quantityCentilitres,
    fatTenths: input.fatTenths,
    snfTenths: input.snfTenths,
  });

  return {
    rateRule,
    ...calc,
  };
}

export async function initializeDefaultRates(
  dairyId: Types.ObjectId,
  adminId: Types.ObjectId
): Promise<{ createdTypes: MilkType[] }> {
  const { cow, buffalo } = await getActiveRateRules(dairyId);
  const createdTypes: MilkType[] = [];
  const effectiveFrom = normalizeUtcDateKey('2026-01-01');

  if (!cow) {
    await MilkRate.create({
      dairyId,
      milkType: 'cow',
      effectiveFrom,
      isActive: true,
      baseRatePaise: 3800,
      baseFatTenths: DEFAULT_QUALITY_BOUNDS.cow.baseFatTenths,
      baseSnfTenths: DEFAULT_QUALITY_BOUNDS.cow.baseSnfTenths,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minFatTenths: DEFAULT_QUALITY_BOUNDS.cow.minFatTenths,
      maxFatTenths: DEFAULT_QUALITY_BOUNDS.cow.maxFatTenths,
      minSnfTenths: DEFAULT_QUALITY_BOUNDS.cow.minSnfTenths,
      maxSnfTenths: DEFAULT_QUALITY_BOUNDS.cow.maxSnfTenths,
      minRatePaise: 2500,
      createdBy: adminId,
    });
    createdTypes.push('cow');
  }

  if (!buffalo) {
    await MilkRate.create({
      dairyId,
      milkType: 'buffalo',
      effectiveFrom,
      isActive: true,
      baseRatePaise: 5400,
      baseFatTenths: DEFAULT_QUALITY_BOUNDS.buffalo.baseFatTenths,
      baseSnfTenths: DEFAULT_QUALITY_BOUNDS.buffalo.baseSnfTenths,
      fatStepPaise: 40,
      snfStepPaise: 25,
      minFatTenths: DEFAULT_QUALITY_BOUNDS.buffalo.minFatTenths,
      maxFatTenths: DEFAULT_QUALITY_BOUNDS.buffalo.maxFatTenths,
      minSnfTenths: DEFAULT_QUALITY_BOUNDS.buffalo.minSnfTenths,
      maxSnfTenths: DEFAULT_QUALITY_BOUNDS.buffalo.maxSnfTenths,
      minRatePaise: 3500,
      createdBy: adminId,
    });
    createdTypes.push('buffalo');
  }

  return { createdTypes };
}

export async function listMilkRates(
  dairyId: Types.ObjectId,
  milkTypeFilter: 'all' | MilkType = 'all',
  asOfDate: Date = normalizeUtcDateKey(new Date())
): Promise<{
  active: { cow: MilkRateDto | null; buffalo: MilkRateDto | null };
  history: MilkRateDto[];
}> {
  const query: FilterQuery<IMilkRateDocument> = { dairyId };
  if (milkTypeFilter !== 'all') {
    query.milkType = milkTypeFilter;
  }

  const [{ cow, buffalo }, historyDocs] = await Promise.all([
    getActiveRateRules(dairyId, asOfDate),
    MilkRate.find(query).sort({ effectiveFrom: -1, createdAt: -1 }).limit(50),
  ]);

  const todayIso = formatUtcDateKey(asOfDate);
  const activeIdByType: Record<MilkType, string | null> = {
    cow: cow ? String(cow._id) : null,
    buffalo: buffalo ? String(buffalo._id) : null,
  };

  const serializeWithContext = (doc: IMilkRateDocument): MilkRateDto => {
    const status = resolveMilkRatePolicyStatus(
      {
        id: String(doc._id),
        isActive: doc.isActive,
        effectiveFrom: formatUtcDateKey(doc.effectiveFrom),
      },
      activeIdByType[doc.milkType],
      todayIso
    );
    return serializeMilkRate(doc, status);
  };

  return {
    active: {
      cow: cow ? serializeWithContext(cow) : null,
      buffalo: buffalo ? serializeWithContext(buffalo) : null,
    },
    history: historyDocs.map(serializeWithContext),
  };
}

/**
 * Publishes a new configurable MilkRate policy for Cow or Buffalo milk.
 * Superseded active rules with effectiveFrom <= the new effectiveFrom are deactivated
 * so existing MilkCollection snapshots remain untouched while new collections adopt the policy.
 */
export async function publishMilkRate(
  dairyId: Types.ObjectId,
  adminId: Types.ObjectId,
  input: CreateMilkRateBody
): Promise<MilkRateDto> {
  const effectiveFrom = normalizeUtcDateKey(input.effectiveFrom ?? new Date());
  const todayKey = normalizeUtcDateKey(new Date());

  // Deactivate older/same-date active rules for this milkType when publishing a current or immediate policy
  if (effectiveFrom <= todayKey) {
    await MilkRate.updateMany(
      {
        dairyId,
        milkType: input.milkType,
        isActive: true,
        effectiveFrom: { $lte: todayKey },
      },
      { $set: { isActive: false } }
    );
  } else {
    // Replace any pending future rule scheduled for the exact same future date
    await MilkRate.updateMany(
      {
        dairyId,
        milkType: input.milkType,
        isActive: true,
        effectiveFrom,
      },
      { $set: { isActive: false } }
    );
  }

  const created = await MilkRate.create({
    dairyId,
    milkType: input.milkType,
    effectiveFrom,
    isActive: true,
    baseRatePaise: input.baseRate,
    baseFatTenths: input.baseFat,
    baseSnfTenths: input.baseSnf,
    fatStepPaise: input.fatStepRate,
    snfStepPaise: input.snfStepRate,
    minFatTenths: input.minFat,
    maxFatTenths: input.maxFat,
    minSnfTenths: input.minSnf,
    maxSnfTenths: input.maxSnf,
    minRatePaise: input.minRatePerLitre,
    createdBy: adminId,
  });

  return serializeMilkRate(created);
}

function buildAxisTenths(minTenths: number, baseTenths: number, maxTenths: number): number[] {
  const span = maxTenths - minTenths;
  const step = span <= 20 ? 2 : span <= 45 ? 5 : 10; // 0.2%, 0.5%, or 1.0% steps for crisp matrix readability
  const values = new Set<number>([minTenths, baseTenths, maxTenths]);
  for (let v = minTenths; v <= maxTenths; v += step) {
    values.add(v);
  }
  return Array.from(values).sort((a, b) => a - b);
}

export async function generateRateMatrix(
  dairyId: Types.ObjectId,
  milkType: MilkType,
  rateRuleId?: string
): Promise<RateMatrixResult> {
  let rule: IMilkRateDocument | null = null;
  if (rateRuleId) {
    rule = await MilkRate.findOne({ _id: rateRuleId, dairyId });
    if (!rule) {
      throw ApiError.notFound('Milk rate rule not found', 'RATE_RULE_NOT_FOUND');
    }
  } else {
    rule = await getActiveRateForDate(dairyId, milkType, normalizeUtcDateKey(new Date()));
  }

  const fatLevelsTenths = buildAxisTenths(
    rule.minFatTenths,
    rule.baseFatTenths,
    rule.maxFatTenths
  );
  const snfLevelsTenths = buildAxisTenths(
    rule.minSnfTenths,
    rule.baseSnfTenths,
    rule.maxSnfTenths
  );

  const cells = fatLevelsTenths.map((fatTenths) =>
    snfLevelsTenths.map((snfTenths) => {
      const calc = calculateMilkRatePaise({
        baseRatePaise: rule.baseRatePaise,
        baseFatTenths: rule.baseFatTenths,
        baseSnfTenths: rule.baseSnfTenths,
        fatStepPaise: rule.fatStepPaise,
        snfStepPaise: rule.snfStepPaise,
        minRatePaise: rule.minRatePaise,
        fatTenths,
        snfTenths,
      });
      return calc.effectiveRatePaise;
    })
  );

  return {
    milkType: rule.milkType,
    rateRule: serializeMilkRate(rule),
    fatLevelsTenths,
    snfLevelsTenths,
    cells,
  };
}
