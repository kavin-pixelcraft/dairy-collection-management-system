import { Types } from 'mongoose';
import { DuplicateCollectionPolicy } from '../constants';
import { DairySettings, IDairySettingsDocument } from '../models';
import { ApiError } from '../utils/ApiError';
import { UpdateDairySettingsBody } from '../validators/settingsValidator';

export interface DairySettingsDto {
  id: string;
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

function serializeDairySettings(doc: IDairySettingsDocument): DairySettingsDto {
  return {
    id: String(doc._id),
    dairyName: doc.dairyName,
    ...(doc.registrationNumber ? { registrationNumber: doc.registrationNumber } : {}),
    ...(doc.phone ? { phone: doc.phone } : {}),
    ...(doc.email ? { email: doc.email } : {}),
    ...(doc.address ? { address: doc.address } : {}),
    currencyCode: doc.currencyCode,
    currencySymbol: doc.currencySymbol,
    timezone: doc.timezone,
    morningSessionLabel: doc.morningSessionLabel,
    morningCutoffTime: doc.morningCutoffTime,
    eveningSessionLabel: doc.eveningSessionLabel,
    eveningCutoffTime: doc.eveningCutoffTime,
    allowOverpayment: doc.allowOverpayment,
    duplicateCollectionPolicy: doc.duplicateCollectionPolicy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function assignOptionalStringField(
  target: IDairySettingsDocument,
  key: 'registrationNumber' | 'phone' | 'email' | 'address',
  value: string | undefined
): void {
  if (value === undefined) return;
  target[key] = value.length > 0 ? value : undefined;
}

export async function getDairySettings(dairyId: Types.ObjectId): Promise<DairySettingsDto> {
  const settings = await DairySettings.findById(dairyId);
  if (!settings) {
    throw ApiError.notFound('Dairy settings not found', 'DAIRY_NOT_FOUND');
  }
  return serializeDairySettings(settings);
}

export async function updateDairySettings(
  dairyId: Types.ObjectId,
  input: UpdateDairySettingsBody
): Promise<DairySettingsDto> {
  const settings = await DairySettings.findById(dairyId);
  if (!settings) {
    throw ApiError.notFound('Dairy settings not found', 'DAIRY_NOT_FOUND');
  }

  const nextMorningCutoff = input.morningCutoffTime ?? settings.morningCutoffTime;
  const nextEveningCutoff = input.eveningCutoffTime ?? settings.eveningCutoffTime;

  if (nextMorningCutoff >= nextEveningCutoff) {
    throw ApiError.badRequest(
      'Morning cutoff time must be earlier than evening cutoff time',
      [
        {
          field: input.morningCutoffTime !== undefined ? 'morningCutoffTime' : 'eveningCutoffTime',
          message: `Morning cutoff (${nextMorningCutoff}) must be earlier than evening cutoff (${nextEveningCutoff})`,
        },
      ],
      'INVALID_SESSION_CUTOFF_ORDER'
    );
  }

  if (input.dairyName !== undefined) settings.dairyName = input.dairyName;
  assignOptionalStringField(settings, 'registrationNumber', input.registrationNumber);
  assignOptionalStringField(settings, 'phone', input.phone);
  assignOptionalStringField(settings, 'email', input.email);
  assignOptionalStringField(settings, 'address', input.address);
  if (input.timezone !== undefined) settings.timezone = input.timezone;

  if (input.morningSessionLabel !== undefined) {
    settings.morningSessionLabel = input.morningSessionLabel;
  }
  if (input.morningCutoffTime !== undefined) {
    settings.morningCutoffTime = input.morningCutoffTime;
  }
  if (input.eveningSessionLabel !== undefined) {
    settings.eveningSessionLabel = input.eveningSessionLabel;
  }
  if (input.eveningCutoffTime !== undefined) {
    settings.eveningCutoffTime = input.eveningCutoffTime;
  }

  await settings.save();
  return serializeDairySettings(settings);
}
