import { Request, Response } from 'express';
import { Types } from 'mongoose';
import * as paymentService from '../services/paymentService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import {
  CreatePaymentBody,
  LedgerSummaryQuery,
  ListPaymentsQuery,
  MonthlyStatementQuery,
  ReversePaymentBody,
} from '../validators/paymentValidator';

export const listPayments = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as ListPaymentsQuery;
  const result = await paymentService.listPayments(req.user.dairyId, query);

  return sendSuccess(
    res,
    200,
    'Payments retrieved',
    { items: result.items, summary: result.summary },
    result.meta
  );
});

export const getLedger = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const query = req.query as unknown as LedgerSummaryQuery;
  const result = await paymentService.getFarmerLedger(req.user.dairyId, query);

  return sendSuccess(res, 200, 'Farmer payment ledger retrieved', result);
});

export const getMonthlyStatement = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const { farmerId } = req.params as { farmerId: string };
  const query = req.query as unknown as MonthlyStatementQuery;
  const result = await paymentService.getFarmerMonthlyStatement(
    req.user.dairyId,
    farmerId,
    query.month
  );

  return sendSuccess(res, 200, 'Monthly farmer statement retrieved', result);
});

export const getPaymentById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const { id } = req.params as { id: string };
  const payment = await paymentService.getPaymentById(req.user.dairyId, id);
  return sendSuccess(res, 200, 'Payment details retrieved', payment);
});

export const createPayment = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const result = await paymentService.createPayment(
    req.user.dairyId,
    new Types.ObjectId(req.user.id),
    req.user.role,
    req.body as CreatePaymentBody
  );

  const statusCode = result.idempotentReplay ? 200 : 201;
  const message = result.idempotentReplay
    ? 'Idempotent payment replay returned'
    : 'Payment recorded successfully';

  return sendSuccess(res, statusCode, message, {
    payment: result.payment,
    farmerLedger: result.farmerLedger,
    idempotentReplay: result.idempotentReplay,
  });
});

export const reversePayment = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized('Authentication required');

  const { id } = req.params as { id: string };
  const { reversalReason } = req.body as ReversePaymentBody;
  const result = await paymentService.reversePayment(
    req.user.dairyId,
    new Types.ObjectId(req.user.id),
    req.user.role,
    id,
    reversalReason
  );

  return sendSuccess(res, 200, 'Payment reversed atomically', result);
});
