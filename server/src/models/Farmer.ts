import { Document, Model, Schema, Types, model } from 'mongoose';
import { FARMER_STATUSES, FarmerStatus, MILK_TYPES, MilkType } from '../constants';

export interface IFarmerBankDetails {
  accountHolder?: string;
  bankName?: string;
  accountNumberEncrypted?: string;
  accountNumberLast4?: string;
  ifscCode?: string;
}

export interface IFarmer {
  dairyId: Types.ObjectId;
  farmerCode: string;
  name: string;
  phone?: string;
  villageOrAddress: string;
  joiningDate: Date;
  milkTypes: MilkType[];
  bankDetails?: IFarmerBankDetails;
  status: FarmerStatus;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IFarmerDocument extends IFarmer, Document {}

const bankDetailsSchema = new Schema<IFarmerBankDetails>(
  {
    accountHolder: { type: String, trim: true, maxlength: 120 },
    bankName: { type: String, trim: true, maxlength: 120 },
    accountNumberEncrypted: { type: String, select: false },
    accountNumberLast4: { type: String, trim: true, maxlength: 4 },
    ifscCode: { type: String, trim: true, uppercase: true, maxlength: 20 },
  },
  { _id: false }
);

const farmerSchema = new Schema<IFarmerDocument>(
  {
    dairyId: {
      type: Schema.Types.ObjectId,
      ref: 'DairySettings',
      required: [true, 'dairyId is required'],
      index: true,
    },
    farmerCode: {
      type: String,
      required: [true, 'Farmer code is required'],
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    name: {
      type: String,
      required: [true, 'Farmer name is required'],
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    phone: {
      type: String,
      required: false,
      trim: true,
      maxlength: 20,
    },
    villageOrAddress: {
      type: String,
      required: [true, 'Village or address is required'],
      trim: true,
      maxlength: 250,
    },
    joiningDate: {
      type: Date,
      required: [true, 'Joining date is required'],
    },
    milkTypes: {
      type: [
        {
          type: String,
          enum: MILK_TYPES,
        },
      ],
      required: true,
      validate: {
        validator: (arr: MilkType[]): boolean => Array.isArray(arr) && arr.length > 0,
        message: 'At least one milk type is required',
      },
    },
    bankDetails: {
      type: bankDetailsSchema,
      required: false,
    },
    status: {
      type: String,
      enum: FARMER_STATUSES,
      required: true,
      default: 'active',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

// Normalize blank/whitespace optional phone values to undefined so missing phones never store ""
farmerSchema.pre('validate', function normalizeOptionalPhone(next) {
  if (typeof this.phone === 'string') {
    const cleaned = this.phone.trim();
    this.phone = cleaned.length > 0 ? cleaned : undefined;
  }
  next();
});

farmerSchema.index({ dairyId: 1, farmerCode: 1 }, { unique: true });
// Non-unique sparse index: supports farmers without phones or sharing a household phone
farmerSchema.index({ dairyId: 1, phone: 1 }, { sparse: true });
farmerSchema.index({ dairyId: 1, status: 1, name: 1 });
farmerSchema.index({ name: 'text', farmerCode: 'text', phone: 'text' });

export const Farmer: Model<IFarmerDocument> = model<IFarmerDocument>('Farmer', farmerSchema);
