import { NextFunction, Request, Response, Router } from 'express';
import * as reportController from '../controllers/reportController';
import { authenticate, authorize } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { assertReportAccess } from '../services/reportService';
import { ApiError } from '../utils/ApiError';
import {
  collectionReportQuerySchema,
  cowVsBuffaloReportQuerySchema,
  farmerCollectionReportQuerySchema,
  milkQualityReportQuerySchema,
  paymentReportQuerySchema,
  pendingPaymentReportQuerySchema,
  ReportType,
  reportTypeParamSchema,
} from '../validators/reportValidator';

function enforceExportReportAccess(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(ApiError.unauthorized('Authentication required'));
    return;
  }
  try {
    const { reportType } = req.params as { reportType: ReportType };
    assertReportAccess(req.user.role, reportType);
    next();
  } catch (err) {
    next(err);
  }
}

export function createReportRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/daily-collections',
    validateRequest({ query: collectionReportQuerySchema }),
    reportController.dailyCollections
  );

  router.get(
    '/monthly-collections',
    validateRequest({ query: collectionReportQuerySchema }),
    reportController.monthlyCollections
  );

  router.get(
    '/farmer-wise-collections',
    validateRequest({ query: farmerCollectionReportQuerySchema }),
    reportController.farmerWiseCollections
  );

  router.get(
    '/cow-vs-buffalo',
    validateRequest({ query: cowVsBuffaloReportQuerySchema }),
    reportController.cowVsBuffalo
  );

  router.get(
    '/milk-quality',
    validateRequest({ query: milkQualityReportQuerySchema }),
    reportController.milkQuality
  );

  router.get(
    '/payments',
    authorize('admin'),
    validateRequest({ query: paymentReportQuerySchema }),
    reportController.payments
  );

  router.get(
    '/pending-payments',
    authorize('admin'),
    validateRequest({ query: pendingPaymentReportQuerySchema }),
    reportController.pendingPayments
  );

  router.get(
    '/:reportType/export',
    validateRequest({ params: reportTypeParamSchema }),
    enforceExportReportAccess,
    reportController.exportCsv
  );

  return router;
}
