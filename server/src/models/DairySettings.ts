import { Document, Model, Schema, model } from 'mongoose';
import {
  DUPLICATE_COLLECTION_POLICIES,
  DuplicateCollectionPolicy,
} from '../constants';

export interface IDairySettings {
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
  duplicateCollectionPolicy: DuplicateCollectionPolicy;
  createdAt: Date;
  updatedAt: Date;
}

export interface IDairySettingsDocument extends IDairySettings, Document {}

const dairySettingsSchema = new Schema<IDairySettingsDocument>(
  {
    dairyName: {
      type: String,
      required: [true, 'Dairy name is required'],
      trim: true,
      maxlength: 120,
      default: 'Green Valley Dairy Cooperative',
    },
    registrationNumber: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 25,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 120,
    },
    address: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    currencyCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      default: 'INR',
      maxlength: 10,
    },
    currencySymbol: {
      type: String,
      required: true,
      trim: true,
      default: '₹',
      maxlength: 5,
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
      default: 'Asia/Kolkata',
      maxlength: 60,
    },
    morningSessionLabel: {
      type: String,
      required: true,
      trim: true,
      default: 'Morning',
      maxlength: 40,
    },
    morningCutoffTime: {
      type: String,
      required: true,
      trim: true,
      default: '11:00',
      match: [/^\d{2}:\d{2}$/, 'morningCutoffTime must be in HH:MM format'],
    },
    eveningSessionLabel: {
      type: String,
      required: true,
      trim: true,
      default: 'Evening',
      maxlength: 40,
    },
    eveningCutoffTime: {
      type: String,
      required: true,
      trim: true,
      default: '20:00',
      match: [/^\d{2}:\d{2}$/, 'eveningCutoffTime must be in HH:MM format'],
    },
    allowOverpayment: {
      type: Boolean,
      required: true,
      default: false,
    },
    duplicateCollectionPolicy: {
      type: String,
      enum: DUPLICATE_COLLECTION_POLICIES,
      required: true,
      default: 'strict',
    },
  },
  {
    timestamps: true,
  }
);

export const DairySettings: Model<IDairySettingsDocument> = model<IDairySettingsDocument>(
  'DairySettings',
  dairySettingsSchema
);
