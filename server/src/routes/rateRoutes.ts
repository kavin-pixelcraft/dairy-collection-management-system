import { Router } from 'express';
import * as rateController from '../controllers/rateController';
import { authenticate, authorize } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import {
  createMilkRateBodySchema,
  listMilkRatesQuerySchema,
  rateMatrixQuerySchema,
} from '../validators/rateValidator';

export function createRateRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validateRequest({ query: listMilkRatesQuerySchema }),
    rateController.listRates
  );

  router.get(
    '/matrix',
    validateRequest({ query: rateMatrixQuerySchema }),
    rateController.getRateMatrix
  );

  router.post(
    '/',
    authorize('admin'),
    validateRequest({ body: createMilkRateBodySchema }),
    rateController.publishRate
  );

  router.post(
    '/init-defaults',
    authorize('admin'),
    rateController.initDefaultRates
  );

  return router;
}
