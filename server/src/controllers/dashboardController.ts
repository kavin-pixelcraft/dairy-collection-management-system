import { Request, Response } from 'express';
import * as dashboardService from '../services/dashboardService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getSummary = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const summary = await dashboardService.getDashboardSummary(req.user.dairyId, req.user.role);
  return sendSuccess(res, 200, 'Dashboard summary retrieved', summary);
});
