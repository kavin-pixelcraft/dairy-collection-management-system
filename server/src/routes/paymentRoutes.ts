import { Router } from 'express';
import * as paymentController from '../controllers/paymentController';
import { authenticate, authorize } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { idParamSchema } from '../validators/common';
import {
  createPaymentBodySchema,
  farmerIdParamSchema,
  ledgerSummaryQuerySchema,
  listPaymentsQuerySchema,
  monthlyStatementQuerySchema,
  reversePaymentBodySchema,
} from '../validators/paymentValidator';

export function createPaymentRouter(): Router {
  const router = Router();

  router.use(authenticate, authorize('admin'));

  router.get(
    '/',
    validateRequest({ query: listPaymentsQuerySchema }),
    paymentController.listPayments
  );

  router.get(
    '/ledger',
    validateRequest({ query: ledgerSummaryQuerySchema }),
    paymentController.getLedger
  );

  router.get(
    '/farmers/:farmerId/statement',
    validateRequest({ params: farmerIdParamSchema, query: monthlyStatementQuerySchema }),
    paymentController.getMonthlyStatement
  );

  router.post(
    '/',
    validateRequest({ body: createPaymentBodySchema }),
    paymentController.createPayment
  );

  router.get(
    '/:id',
    validateRequest({ params: idParamSchema }),
    paymentController.getPaymentById
  );

  router.post(
    '/:id/reverse',
    validateRequest({ params: idParamSchema, body: reversePaymentBodySchema }),
    paymentController.reversePayment
  );

  return router;
}
