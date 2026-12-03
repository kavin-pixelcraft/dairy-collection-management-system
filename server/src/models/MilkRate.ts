import { Document, Model, Schema, Types, model } from 'mongoose';
import { MILK_TYPES, MilkType } from '../constants';
import { nonNegativeIntegerValidator, safeIntegerValidator } from './shared';

export interface IMilkRate {
  dairyId: Types.ObjectId;
  milkType: MilkType;
  effectiveFrom: Date;
  isActive: boolean;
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
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMilkRateDocument extends IMilkRate, Document {}

const milkRateSchema = new Schema<IMilkRateDocument>(
  {
    dairyId: {
      type: Schema.Types.ObjectId,
      ref: 'DairySettings',
      required: [true, 'dairyId is required'],
      index: true,
    },
    milkType: {
      type: String,
      enum: MILK_TYPES,
      required: [true, 'Milk type is required'],
    },
    effectiveFrom: {
      type: Date,
      required: [true, 'Effective date is required'],
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    baseRatePaise: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    baseFatTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    baseSnfTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    fatStepPaise: {
      type: Number,
      required: true,
      validate: safeIntegerValidator,
    },
    snfStepPaise: {
      type: Number,
      required: true,
      validate: safeIntegerValidator,
    },
    minFatTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    maxFatTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    minSnfTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    maxSnfTenths: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    minRatePaise: {
      type: Number,
      required: true,
      validate: nonNegativeIntegerValidator,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

milkRateSchema.pre('validate', function validateQualityBounds(next) {
  if (this.minFatTenths > this.baseFatTenths || this.baseFatTenths > this.maxFatTenths) {
    this.invalidate(
      'baseFatTenths',
      'baseFatTenths must fall within [minFatTenths, maxFatTenths]'
    );
  }
  if (this.minSnfTenths > this.baseSnfTenths || this.baseSnfTenths > this.maxSnfTenths) {
    this.invalidate(
      'baseSnfTenths',
      'baseSnfTenths must fall within [minSnfTenths, maxSnfTenths]'
    );
  }
  next();
});

milkRateSchema.index({ dairyId: 1, milkType: 1, isActive: 1, effectiveFrom: -1 });

export const MilkRate: Model<IMilkRateDocument> = model<IMilkRateDocument>('MilkRate', milkRateSchema);
