import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  COLLECTION_SESSIONS,
  COLLECTION_STATUSES,
  CollectionSession,
  CollectionStatus,
  MILK_TYPES,
  MilkType,
} from '../constants';
import {
  IAuditLogEntry,
  auditLogEntrySchema,
  nonNegativeIntegerValidator,
  positiveIntegerValidator,
  safeIntegerValidator,
} from './shared';

export interface IPricingSnapshot {
  baseRatePaise: number;
  baseFatTenths: number;
  baseSnfTenths: number;
  fatStepPaise: number;
  snfStepPaise: number;
  minRatePaise: number;
}

export interface IMilkCollection {
  dairyId: Types.ObjectId;
  farmer: Types.ObjectId;
  farmerCodeSnapshot: string;
  farmerNameSnapshot: string;
  collectionDate: Date;
  session: CollectionSession;
  milkType: MilkType;
  quantityCentilitres: number;
  fatTenths: number;
  snfTenths: number;
  ratePerLitrePaise: number;
  totalAmountPaise: number;
  rateRuleId: Types.ObjectId;
  pricingSnapshot: IPricingSnapshot;
  status: CollectionStatus;
  voidReason?: string;
  auditLog: IAuditLogEntry[];
  recordedBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMilkCollectionDocument extends IMilkCollection, Document {}

const pricingSnapshotSchema = new Schema<IPricingSnapshot>(
  {
    baseRatePaise: { type: Number, required: true, validate: nonNegativeIntegerValidator },
    baseFatTenths: { type: Number, required: true, validate: nonNegativeIntegerValidator },
    baseSnfTenths: { type: Number, required: true, validate: nonNegativeIntegerValidator },
    fatStepPaise: { type: Number, required: true, validate: safeIntegerValidator },
    snfStepPaise: { type: Number, required: true, validate: safeIntegerValidator },
    minRatePaise: { type: Number, required: true, validate: nonNegativeIntegerValidator },
  },
  { _id: false }
);

const milkCollectionSchema = new Schema<IMilkCollectionDocument>(
  {
    dairyId: {
      type: Schema.Types.ObjectId,
      ref: 'DairySettings',
      required: [true, 'dairyId is required'],
      index: true,
    },
    farmer: {
      type: Schema.Types.ObjectId,
      ref: 'Farmer',
      required: [true, 'Farmer is required'],
    },
    farmerCodeSnapshot: {
      type: String,
      required: true,
      trim: true,
    },
    farmerNameSnapshot: {
      type: String,
      required: true,
      trim: true,
    },
    collectionDate: {
      type: Date,
      required: [true, 'Collection date is required'],
    },
    session: {
      type: String,
      enum: COLLECTION_SESSIONS,
      required: [true, 'Collection session is required'],
    },
    milkType: {
      type: String,
      enum: MILK_TYPES,
      required: [true, 'Milk type is required'],
    },
    quantityCentilitres: {
      type: Number,
      required: true,
      validate: positiveIntegerValidator,
    },
    fatTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    snfTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    ratePerLitrePaise: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    totalAmountPaise: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    rateRuleId: {
      type: Schema.Types.ObjectId,
      ref: 'MilkRate',
      required: true,
    },
    pricingSnapshot: {
      type: pricingSnapshotSchema,
      required: true,
    },
    status: {
      type: String,
      enum: COLLECTION_STATUSES,
      required: true,
      default: 'recorded',
    },
    voidReason: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    auditLog: {
      type: [auditLogEntrySchema],
      default: [],
    },
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

// Enforces duplicate prevention for active ('recorded') collections per farmer/date/session/milkType
milkCollectionSchema.index(
  { dairyId: 1, farmer: 1, collectionDate: 1, session: 1, milkType: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'recorded' },
  }
);

milkCollectionSchema.index({ dairyId: 1, collectionDate: -1, session: 1 });
milkCollectionSchema.index({ dairyId: 1, farmer: 1, collectionDate: -1 });

export const MilkCollection: Model<IMilkCollectionDocument> = model<IMilkCollectionDocument>(
  'MilkCollection',
  milkCollectionSchema
);
