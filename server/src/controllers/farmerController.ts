import { Request, Response } from 'express';
import * as farmerService from '../services/farmerService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import {
  CreateFarmerBody,
  ListFarmersQuery,
  UpdateFarmerBody,
  UpdateFarmerStatusBody,
} from '../validators/farmerValidator';

export const listFarmers = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const query = req.query as unknown as ListFarmersQuery;
  const result = await farmerService.listFarmers(req.user.dairyId, req.user.role, query);

  return sendSuccess(res, 200, 'Farmers retrieved', result.items, result.meta);
});

export const createFarmer = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const result = await farmerService.createFarmer(
    req.user.dairyId,
    req.user.role,
    req.body as CreateFarmerBody
  );

  return sendSuccess(res, 201, 'Farmer registered successfully', result);
});

export const getFarmerDetail = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const detail = await farmerService.getFarmerDetail(
    req.user.dairyId,
    req.user.role,
    String(req.params.id)
  );

  return sendSuccess(res, 200, 'Farmer details retrieved', detail);
});

export const updateFarmer = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const result = await farmerService.updateFarmer(
    req.user.dairyId,
    req.user.role,
    String(req.params.id),
    req.body as UpdateFarmerBody
  );

  return sendSuccess(res, 200, 'Farmer updated successfully', result);
});

export const updateFarmerStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const { status } = req.body as UpdateFarmerStatusBody;
  const farmer = await farmerService.updateFarmerStatus(
    req.user.dairyId,
    req.user.role,
    String(req.params.id),
    status
  );

  return sendSuccess(res, 200, `Farmer marked as ${status}`, farmer);
});
