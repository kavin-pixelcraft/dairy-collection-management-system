import { Request, Response } from 'express';
import { Types } from 'mongoose';
import * as collectionService from '../services/collectionService';
import * as rateCalculationService from '../services/rateCalculationService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { normalizeUtcDateKey } from '../utils/date';
import {
  CreateCollectionBody,
  ListCollectionsQuery,
  QuoteCollectionQuery,
  UpdateCollectionBody,
  VoidCollectionBody,
} from '../validators/collectionValidator';

export const listCollections = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as ListCollectionsQuery;
  const result = await collectionService.listCollections(req.user.dairyId, query);

  return sendSuccess(
    res,
    200,
    'Milk collections retrieved',
    { items: result.items, summary: result.summary },
    result.meta
  );
});

export const quoteCollection = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as QuoteCollectionQuery;
  const dateKey = normalizeUtcDateKey(query.collectionDate ?? new Date());

  const quote = await rateCalculationService.quoteMilkCollection(req.user.dairyId, {
    milkType: query.milkType,
    collectionDate: dateKey,
    quantityCentilitres: query.quantityLitres,
    fatTenths: query.fatPercentage,
    snfTenths: query.snfPercentage,
  });

  return sendSuccess(res, 200, 'Collection rate quoted', {
    rateRuleId: String(quote.rateRule._id),
    milkType: quote.rateRule.milkType,
    ratePerLitrePaise: quote.ratePerLitrePaise,
    totalAmountPaise: quote.totalAmountPaise,
    pricingSnapshot: quote.pricingSnapshot,
  });
});

export const getRatesStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const { cow, buffalo } = await rateCalculationService.getActiveRateRules(req.user.dairyId);
  return sendSuccess(res, 200, 'Active milk rate status retrieved', {
    hasCowRate: Boolean(cow),
    hasBuffaloRate: Boolean(buffalo),
    cow: cow
      ? {
          id: String(cow._id),
          baseRatePaise: cow.baseRatePaise,
          baseFatTenths: cow.baseFatTenths,
          baseSnfTenths: cow.baseSnfTenths,
          minFatTenths: cow.minFatTenths,
          maxFatTenths: cow.maxFatTenths,
          minSnfTenths: cow.minSnfTenths,
          maxSnfTenths: cow.maxSnfTenths,
        }
      : null,
    buffalo: buffalo
      ? {
          id: String(buffalo._id),
          baseRatePaise: buffalo.baseRatePaise,
          baseFatTenths: buffalo.baseFatTenths,
          baseSnfTenths: buffalo.baseSnfTenths,
          minFatTenths: buffalo.minFatTenths,
          maxFatTenths: buffalo.maxFatTenths,
          minSnfTenths: buffalo.minSnfTenths,
          maxSnfTenths: buffalo.maxSnfTenths,
        }
      : null,
  });
});

export const initDefaultRates = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const result = await rateCalculationService.initializeDefaultRates(
    req.user.dairyId,
    new Types.ObjectId(req.user.id)
  );

  return sendSuccess(res, 201, 'Standard milk rates initialized', result);
});

export const createCollection = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const created = await collectionService.createCollection(
    req.user.dairyId,
    { id: req.user.id, role: req.user.role },
    req.body as CreateCollectionBody
  );

  return sendSuccess(res, 201, 'Milk collection recorded', created);
});

export const getCollectionById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const collection = await collectionService.getCollectionById(
    req.user.dairyId,
    String(req.params.id)
  );

  return sendSuccess(res, 200, 'Milk collection retrieved', collection);
});

export const updateCollection = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const updated = await collectionService.updateCollection(
    req.user.dairyId,
    { id: req.user.id, role: req.user.role },
    String(req.params.id),
    req.body as UpdateCollectionBody
  );

  return sendSuccess(res, 200, 'Milk collection updated', updated);
});

export const voidCollection = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const { voidReason } = req.body as VoidCollectionBody;
  const voided = await collectionService.voidCollection(
    req.user.dairyId,
    { id: req.user.id, role: req.user.role },
    String(req.params.id),
    voidReason
  );

  return sendSuccess(res, 200, 'Milk collection voided', voided);
});
