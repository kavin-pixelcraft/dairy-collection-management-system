import { Schema, Types } from 'mongoose';
import { AUDIT_ACTIONS, AuditAction, USER_ROLES, UserRole } from '../constants';

export interface IAuditLogEntry {
  action: AuditAction;
  actorId: Types.ObjectId;
  actorRole: UserRole;
  timestamp: Date;
  reason?: string;
  changes?: Record<string, unknown>;
}

export const auditLogEntrySchema = new Schema<IAuditLogEntry>(
  {
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actorRole: {
      type: String,
      enum: USER_ROLES,
      required: true,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    changes: {
      type: Schema.Types.Mixed,
    },
  },
  { _id: false }
);

export const safeIntegerValidator = {
  validator: (value: number): boolean => Number.isSafeInteger(value),
  message: '{PATH} must be a safe integer',
};

export const nonNegativeIntegerValidator = {
  validator: (value: number): boolean => Number.isSafeInteger(value) && value >= 0,
  message: '{PATH} must be a non-negative integer',
};

export const positiveIntegerValidator = {
  validator: (value: number): boolean => Number.isSafeInteger(value) && value > 0,
  message: '{PATH} must be a positive integer',
};
