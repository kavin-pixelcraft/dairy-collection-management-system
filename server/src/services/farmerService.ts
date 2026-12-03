import { FilterQuery, Types } from 'mongoose';
import { getEnv } from '../config/env';
import { FarmerStatus, MilkType, UserRole } from '../constants';
import {
  Farmer,
  IFarmerBankDetails,
  IFarmerDocument,
  MilkCollection,
  Payment,
} from '../models';
import { ApiError } from '../utils/ApiError';
import { PaginationMeta } from '../utils/ApiResponse';
import {
  decryptField,
  encryptField,
  extractAccountLast4,
  maskAccountNumber,
} from '../utils/crypto';
import { formatUtcDateKey, normalizeUtcDateKey } from '../utils/date';
import { buildPaginationMeta, parsePagination } from '../utils/pagination';
import {
  CreateFarmerBody,
  ListFarmersQuery,
  UpdateFarmerBody,
} from '../validators/farmerValidator';

export interface SanitizedBankDetails {
  accountHolder?: string;
  bankName?: string;
  accountNumberMasked?: string;
  accountNumberLast4?: string;
  accountNumber?: string;
  ifscCode?: string;
}

export interface FarmerDto {
  id: string;
  dairyId: string;
  farmerCode: string;
  name: string;
  phone?: string;
  villageOrAddress: string;
  joiningDate: string;
  milkTypes: MilkType[];
  bankDetails?: SanitizedBankDetails;
  status: FarmerStatus;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FarmerDetailDto {
  farmer: FarmerDto;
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeBankDetails(
  bankDetails: IFarmerBankDetails | undefined,
  role: UserRole,
  includeDecrypted: boolean
): SanitizedBankDetails | undefined {
  if (role !== 'admin' || !bankDetails) {
    return undefined;
  }

  const hasAny =
    bankDetails.accountHolder ||
    bankDetails.bankName ||
    bankDetails.accountNumberLast4 ||
    bankDetails.ifscCode;

  if (!hasAny) {
    return undefined;
  }

  let decryptedAccount: string | undefined;
  if (includeDecrypted && bankDetails.accountNumberEncrypted) {
    decryptedAccount = decryptField(
      bankDetails.accountNumberEncrypted,
      getEnv().FIELD_ENCRYPTION_KEY
    );
  }

  return {
    ...(bankDetails.accountHolder ? { accountHolder: bankDetails.accountHolder } : {}),
    ...(bankDetails.bankName ? { bankName: bankDetails.bankName } : {}),
    ...(bankDetails.accountNumberLast4
      ? {
          accountNumberLast4: bankDetails.accountNumberLast4,
          accountNumberMasked: maskAccountNumber(bankDetails.accountNumberLast4),
        }
      : {}),
    ...(decryptedAccount ? { accountNumber: decryptedAccount } : {}),
    ...(bankDetails.ifscCode ? { ifscCode: bankDetails.ifscCode } : {}),
  };
}

export function serializeFarmer(
  doc: IFarmerDocument,
  role: UserRole,
  includeDecryptedBank = false
): FarmerDto {
  const bankDetails = serializeBankDetails(doc.bankDetails, role, includeDecryptedBank);
  return {
    id: String(doc._id),
    dairyId: String(doc.dairyId),
    farmerCode: doc.farmerCode,
    name: doc.name,
    ...(doc.phone ? { phone: doc.phone } : {}),
    villageOrAddress: doc.villageOrAddress,
    joiningDate: formatUtcDateKey(doc.joiningDate),
    milkTypes: doc.milkTypes,
    ...(bankDetails ? { bankDetails } : {}),
    status: doc.status,
    ...(doc.notes ? { notes: doc.notes } : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function buildEncryptedBankDetails(
  input: NonNullable<CreateFarmerBody['bankDetails']>,
  existing?: IFarmerBankDetails
): IFarmerBankDetails | undefined {
  const merged: IFarmerBankDetails = {
    ...(existing?.accountHolder ? { accountHolder: existing.accountHolder } : {}),
    ...(existing?.bankName ? { bankName: existing.bankName } : {}),
    ...(existing?.accountNumberEncrypted
      ? { accountNumberEncrypted: existing.accountNumberEncrypted }
      : {}),
    ...(existing?.accountNumberLast4 ? { accountNumberLast4: existing.accountNumberLast4 } : {}),
    ...(existing?.ifscCode ? { ifscCode: existing.ifscCode } : {}),
  };

  if (input.accountHolder !== undefined) {
    merged.accountHolder = input.accountHolder;
  }
  if (input.bankName !== undefined) {
    merged.bankName = input.bankName;
  }
  if (input.ifscCode !== undefined) {
    merged.ifscCode = input.ifscCode;
  }
  if (input.accountNumber !== undefined) {
    merged.accountNumberEncrypted = encryptField(
      input.accountNumber,
      getEnv().FIELD_ENCRYPTION_KEY
    );
    merged.accountNumberLast4 = extractAccountLast4(input.accountNumber);
  }

  const hasContent =
    merged.accountHolder ||
    merged.bankName ||
    merged.accountNumberEncrypted ||
    merged.ifscCode;

  return hasContent ? merged : undefined;
}

async function generateNextFarmerCode(dairyId: Types.ObjectId): Promise<string> {
  const docs = await Farmer.find({
    dairyId,
    farmerCode: { $regex: /^FRM-\d+$/ },
  })
    .select('farmerCode')
    .lean();

  let maxNum = 0;
  for (const d of docs) {
    const num = Number(d.farmerCode.slice(4));
    if (Number.isInteger(num) && num > maxNum) {
      maxNum = num;
    }
  }

  return `FRM-${String(maxNum + 1).padStart(4, '0')}`;
}

async function checkSharedPhoneWarning(
  dairyId: Types.ObjectId,
  phone: string | undefined,
  excludeFarmerId?: Types.ObjectId
): Promise<string | undefined> {
  if (!phone) return undefined;
  const query: FilterQuery<IFarmerDocument> = { dairyId, phone };
  if (excludeFarmerId) {
    query._id = { $ne: excludeFarmerId };
  }
  const count = await Farmer.countDocuments(query);
  if (count > 0) {
    return `Phone number is also linked to ${count} other farmer profile(s).`;
  }
  return undefined;
}

export async function listFarmers(
  dairyId: Types.ObjectId,
  role: UserRole,
  query: ListFarmersQuery
): Promise<{ items: FarmerDto[]; meta: PaginationMeta }> {
  const { page, limit, skip } = parsePagination(query.page, query.limit, 10, 50);

  const filter: FilterQuery<IFarmerDocument> = { dairyId };

  if (query.status !== 'all') {
    filter.status = query.status;
  }

  if (query.milkType !== 'all') {
    filter.milkTypes = query.milkType;
  }

  if (query.search && query.search.length > 0) {
    const safeRegex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [
      { name: safeRegex },
      { farmerCode: safeRegex },
      { phone: safeRegex },
      { villageOrAddress: safeRegex },
    ];
  }

  const [docs, total] = await Promise.all([
    Farmer.find(filter)
      .sort({ createdAt: -1, farmerCode: 1 })
      .skip(skip)
      .limit(limit),
    Farmer.countDocuments(filter),
  ]);

  return {
    items: docs.map((d) => serializeFarmer(d, role, false)),
    meta: buildPaginationMeta(page, limit, total),
  };
}

export async function createFarmer(
  dairyId: Types.ObjectId,
  role: UserRole,
  input: CreateFarmerBody
): Promise<{ farmer: FarmerDto; warning?: string }> {
  if (input.bankDetails && role !== 'admin') {
    throw ApiError.forbidden(
      'Only administrators can record farmer bank details',
      'BANK_DETAILS_FORBIDDEN'
    );
  }

  const joiningDate = normalizeUtcDateKey(input.joiningDate ?? new Date());
  const bankDetails =
    role === 'admin' && input.bankDetails
      ? buildEncryptedBankDetails(input.bankDetails)
      : undefined;

  let farmerCode = input.farmerCode;
  if (farmerCode) {
    const exists = await Farmer.exists({ dairyId, farmerCode });
    if (exists) {
      throw ApiError.conflict(`Farmer ID "${farmerCode}" already exists`, 'FARMER_CODE_EXISTS');
    }
  } else {
    farmerCode = await generateNextFarmerCode(dairyId);
  }

  const created = await Farmer.create({
    dairyId,
    farmerCode,
    name: input.name,
    ...(input.phone ? { phone: input.phone } : {}),
    villageOrAddress: input.villageOrAddress,
    joiningDate,
    milkTypes: input.milkTypes,
    ...(bankDetails ? { bankDetails } : {}),
    status: 'active',
    ...(input.notes ? { notes: input.notes } : {}),
  });

  const warning = await checkSharedPhoneWarning(dairyId, created.phone, created._id as Types.ObjectId);

  return {
    farmer: serializeFarmer(created, role, false),
    ...(warning ? { warning } : {}),
  };
}

export async function getFarmerDetail(
  dairyId: Types.ObjectId,
  role: UserRole,
  farmerId: string
): Promise<FarmerDetailDto> {
  const farmerQuery = Farmer.findOne({ _id: farmerId, dairyId });
  if (role === 'admin') {
    farmerQuery.select('+bankDetails.accountNumberEncrypted');
  }
  const farmerDoc = await farmerQuery;

  if (!farmerDoc) {
    throw ApiError.notFound('Farmer not found', 'FARMER_NOT_FOUND');
  }

  const farmerObjId = farmerDoc._id as Types.ObjectId;

  const [collectionStats, recentCollections, paymentStats, recentPayments] = await Promise.all([
    MilkCollection.aggregate<{
      count: number;
      totalCentilitres: number;
      totalEarnedPaise: number;
    }>([
      { $match: { dairyId, farmer: farmerObjId, status: 'recorded' } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalCentilitres: { $sum: '$quantityCentilitres' },
          totalEarnedPaise: { $sum: '$totalAmountPaise' },
        },
      },
    ]),
    MilkCollection.find({ dairyId, farmer: farmerObjId })
      .sort({ collectionDate: -1, createdAt: -1 })
      .limit(20)
      .lean(),
    role === 'admin'
      ? Payment.aggregate<{ totalPaidPaise: number }>([
          { $match: { dairyId, farmer: farmerObjId, status: 'completed' } },
          { $group: { _id: null, totalPaidPaise: { $sum: '$amountPaise' } } },
        ])
      : Promise.resolve([]),
    role === 'admin'
      ? Payment.find({ dairyId, farmer: farmerObjId })
          .sort({ paymentDate: -1, createdAt: -1 })
          .limit(20)
          .lean()
      : Promise.resolve([]),
  ]);

  const stats = collectionStats[0];
  const totalEarnedPaise = stats?.totalEarnedPaise ?? 0;
  const totalPaidPaise = paymentStats[0]?.totalPaidPaise ?? 0;

  return {
    farmer: serializeFarmer(farmerDoc, role, role === 'admin'),
    summary: {
      totalCollectionsCount: stats?.count ?? 0,
      totalLitresCentilitres: stats?.totalCentilitres ?? 0,
      totalEarnedPaise: role === 'admin' ? totalEarnedPaise : null,
      totalPaidPaise: role === 'admin' ? totalPaidPaise : null,
      pendingBalancePaise: role === 'admin' ? totalEarnedPaise - totalPaidPaise : null,
    },
    recentCollections: recentCollections.map((c) => ({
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
    recentPayments: recentPayments.map((p) => ({
      id: String(p._id),
      paymentNumber: p.paymentNumber,
      paymentDate: formatUtcDateKey(p.paymentDate),
      amountPaise: p.amountPaise,
      method: p.method,
      ...(p.referenceNumber ? { referenceNumber: p.referenceNumber } : {}),
      status: p.status,
    })),
  };
}

export async function updateFarmer(
  dairyId: Types.ObjectId,
  role: UserRole,
  farmerId: string,
  input: UpdateFarmerBody
): Promise<{ farmer: FarmerDto; warning?: string }> {
  if (input.bankDetails !== undefined && role !== 'admin') {
    throw ApiError.forbidden(
      'Only administrators can modify farmer bank details',
      'BANK_DETAILS_FORBIDDEN'
    );
  }

  const farmer = await Farmer.findOne({ _id: farmerId, dairyId }).select(
    '+bankDetails.accountNumberEncrypted'
  );
  if (!farmer) {
    throw ApiError.notFound('Farmer not found', 'FARMER_NOT_FOUND');
  }

  if (input.name !== undefined) farmer.name = input.name;
  if ('phone' in input) {
    farmer.phone = input.phone;
  }
  if (input.villageOrAddress !== undefined) farmer.villageOrAddress = input.villageOrAddress;
  if (input.joiningDate !== undefined) {
    farmer.joiningDate = normalizeUtcDateKey(input.joiningDate);
  }
  if (input.milkTypes !== undefined) farmer.milkTypes = input.milkTypes;
  if ('notes' in input) {
    farmer.notes = input.notes;
  }

  if (role === 'admin' && input.bankDetails !== undefined) {
    farmer.bankDetails = buildEncryptedBankDetails(input.bankDetails, farmer.bankDetails);
  }

  await farmer.save();

  const warning = await checkSharedPhoneWarning(dairyId, farmer.phone, farmer._id as Types.ObjectId);

  return {
    farmer: serializeFarmer(farmer, role, false),
    ...(warning ? { warning } : {}),
  };
}

export async function updateFarmerStatus(
  dairyId: Types.ObjectId,
  role: UserRole,
  farmerId: string,
  status: FarmerStatus
): Promise<FarmerDto> {
  const farmer = await Farmer.findOneAndUpdate(
    { _id: farmerId, dairyId },
    { $set: { status } },
    { new: true, runValidators: true }
  );
  if (!farmer) {
    throw ApiError.notFound('Farmer not found', 'FARMER_NOT_FOUND');
  }

  return serializeFarmer(farmer, role, false);
}
