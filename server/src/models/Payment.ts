import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PaymentMethod,
  PaymentStatus,
} from '../constants';
import { IAuditLogEntry, auditLogEntrySchema, positiveIntegerValidator } from './shared';

export interface IPayment {
  dairyId: Types.ObjectId;
  paymentNumber: string;
  idempotencyKey: string;
  farmer: Types.ObjectId;
  amountPaise: number;
  paymentDate: Date;
  method: PaymentMethod;
  referenceNumber?: string;
  periodFrom?: Date;
  periodTo?: Date;
  notes?: string;
  status: PaymentStatus;
  reversalReason?: string;
  reversedBy?: Types.ObjectId;
  reversedAt?: Date;
  auditLog: IAuditLogEntry[];
  recordedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPaymentDocument extends IPayment, Document {}

const paymentSchema = new Schema<IPaymentDocument>(
  {
    dairyId: {
      type: Schema.Types.ObjectId,
      ref: 'DairySettings',
      required: [true, 'dairyId is required'],
      index: true,
    },
    paymentNumber: {
      type: String,
      required: [true, 'Payment number is required'],
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    idempotencyKey: {
      type: String,
      required: [true, 'Idempotency key is required'],
      trim: true,
      maxlength: 100,
    },
    farmer: {
      type: Schema.Types.ObjectId,
      ref: 'Farmer',
      required: [true, 'Farmer is required'],
    },
    amountPaise: {
      type: Number,
      required: true,
      validate: positiveIntegerValidator,
    },
    paymentDate: {
      type: Date,
      required: [true, 'Payment date is required'],
    },
    method: {
      type: String,
      enum: PAYMENT_METHODS,
      required: [true, 'Payment method is required'],
    },
    referenceNumber: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    periodFrom: {
      type: Date,
    },
    periodTo: {
      type: Date,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 400,
    },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      required: true,
      default: 'completed',
    },
    reversalReason: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    reversedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    reversedAt: {
      type: Date,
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
  },
  {
    timestamps: true,
  }
);

paymentSchema.pre('validate', function validatePaymentRules(next) {
  if (this.method === 'bank_transfer' && !this.referenceNumber?.trim()) {
    this.invalidate('referenceNumber', 'Reference number is required for bank transfer payments');
  }
  if (this.status === 'reversed' && !this.reversalReason?.trim()) {
    this.invalidate('reversalReason', 'Reversal reason is required when payment status is reversed');
  }
  next();
});

paymentSchema.index({ dairyId: 1, paymentNumber: 1 }, { unique: true });
paymentSchema.index({ dairyId: 1, idempotencyKey: 1 }, { unique: true });
paymentSchema.index({ dairyId: 1, farmer: 1, paymentDate: -1 });
paymentSchema.index({ dairyId: 1, paymentDate: -1, status: 1 });

export const Payment: Model<IPaymentDocument> = model<IPaymentDocument>('Payment', paymentSchema);
