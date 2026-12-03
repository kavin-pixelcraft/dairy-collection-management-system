import { Request, Response } from 'express';
import * as settingsService from '../services/settingsService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { UpdateDairySettingsBody } from '../validators/settingsValidator';

export const getSettings = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const settings = await settingsService.getDairySettings(req.user.dairyId);
  return sendSuccess(res, 200, 'Dairy settings retrieved', settings);
});

export const updateSettings = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const updated = await settingsService.updateDairySettings(
    req.user.dairyId,
    req.body as UpdateDairySettingsBody
  );
  return sendSuccess(res, 200, 'Dairy settings updated successfully', updated);
});
