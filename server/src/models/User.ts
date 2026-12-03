import { Document, Model, Schema, Types, model } from 'mongoose';
import { USER_ROLES, UserRole } from '../constants';
import { nonNegativeIntegerValidator } from './shared';

export interface IActiveSession {
  sessionId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent?: string;
  createdAt: Date;
}

export interface IUser {
  dairyId: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
  tokenVersion: number;
  activeSessions: IActiveSession[];
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserDocument extends IUser, Document {}

const activeSessionSchema = new Schema<IActiveSession>(
  {
    sessionId: { type: String, required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    userAgent: { type: String, trim: true, maxlength: 300 },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const userSchema = new Schema<IUserDocument>(
  {
    dairyId: {
      type: Schema.Types.ObjectId,
      ref: 'DairySettings',
      required: [true, 'dairyId is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      trim: true,
      lowercase: true,
      maxlength: 150,
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      default: 'operator',
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 0,
      validate: nonNegativeIntegerValidator,
    },
    activeSessions: {
      type: [activeSessionSchema],
      default: [],
      select: false,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ dairyId: 1, email: 1 }, { unique: true });

export const User: Model<IUserDocument> = model<IUserDocument>('User', userSchema);
