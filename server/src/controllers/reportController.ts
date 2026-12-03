import { Request, Response } from 'express';
import * as reportService from '../services/reportService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import {
  CollectionReportQuery,
  CowVsBuffaloReportQuery,
  FarmerCollectionReportQuery,
  MilkQualityReportQuery,
  PaymentReportQuery,
  PendingPaymentReportQuery,
  ReportType,
} from '../validators/reportValidator';

export const dailyCollections = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as CollectionReportQuery;
  const result = await reportService.getDailyCollectionReport(req.user.dairyId, query);

  return sendSuccess(res, 200, 'Daily collection report retrieved', result);
});

export const monthlyCollections = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as CollectionReportQuery;
  const result = await reportService.getMonthlyCollectionReport(req.user.dairyId, query);

  return sendSuccess(res, 200, 'Monthly collection report retrieved', result);
});

export const farmerWiseCollections = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as FarmerCollectionReportQuery;
  const result = await reportService.getFarmerWiseCollectionReport(req.user.dairyId, query);

  return sendSuccess(res, 200, 'Farmer-wise collection report retrieved', result);
});

export const cowVsBuffalo = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as CowVsBuffaloReportQuery;
  const result = await reportService.getCowVsBuffaloReport(req.user.dairyId, query);

  return sendSuccess(res, 200, 'Cow vs. Buffalo comparison report retrieved', result);
});

export const milkQuality = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as MilkQualityReportQuery;
  const result = await reportService.getMilkQualityReport(req.user.dairyId, query);

  return sendSuccess(res, 200, 'Milk quality report retrieved', result);
});

export const payments = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as PaymentReportQuery;
  const result = await reportService.getPaymentReport(
    req.user.dairyId,
    query,
    req.user.role
  );

  return sendSuccess(res, 200, 'Payment report retrieved', result);
});

export const pendingPayments = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as PendingPaymentReportQuery;
  const result = await reportService.getPendingPaymentReport(
    req.user.dairyId,
    query,
    req.user.role
  );

  return sendSuccess(res, 200, 'Pending payment report retrieved', result);
});

export const exportCsv = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const { reportType } = req.params as { reportType: ReportType };
  const { filename, csv } = await reportService.exportReportCsv(
    req.user.dairyId,
    req.user.role,
    reportType,
    req.query as Record<string, unknown>
  );

  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  return res.status(200).send(csv);
});
