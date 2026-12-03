import { Request, Response } from 'express';
import { Types } from 'mongoose';
import * as rateCalculationService from '../services/rateCalculationService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import {
  CreateMilkRateBody,
  ListMilkRatesQuery,
  RateMatrixQuery,
} from '../validators/rateValidator';

export const listRates = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as ListMilkRatesQuery;
  const result = await rateCalculationService.listMilkRates(req.user.dairyId, query.milkType);

  return sendSuccess(res, 200, 'Milk rate policies retrieved', result);
});

export const getRateMatrix = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as RateMatrixQuery;
  const matrix = await rateCalculationService.generateRateMatrix(
    req.user.dairyId,
    query.milkType,
    query.rateRuleId
  );

  return sendSuccess(res, 200, 'Milk rate chart matrix generated', matrix);
});

export const publishRate = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const created = await rateCalculationService.publishMilkRate(
    req.user.dairyId,
    new Types.ObjectId(req.user.id),
    req.body as CreateMilkRateBody
  );

  return sendSuccess(res, 201, 'Milk rate policy published', created);
});

export const initDefaultRates = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const result = await rateCalculationService.initializeDefaultRates(
    req.user.dairyId,
    new Types.ObjectId(req.user.id)
  );

  return sendSuccess(res, 201, 'Standard milk rates initialized', result);
});
