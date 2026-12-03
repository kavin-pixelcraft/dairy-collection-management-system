import { Router } from 'express';
import * as farmerController from '../controllers/farmerController';
import { authenticate, authorize } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { idParamSchema } from '../validators/common';
import {
  createFarmerBodySchema,
  listFarmersQuerySchema,
  updateFarmerBodySchema,
  updateFarmerStatusBodySchema,
} from '../validators/farmerValidator';

export function createFarmerRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validateRequest({ query: listFarmersQuerySchema }),
    farmerController.listFarmers
  );

  router.post(
    '/',
    validateRequest({ body: createFarmerBodySchema }),
    farmerController.createFarmer
  );

  router.get(
    '/:id',
    validateRequest({ params: idParamSchema }),
    farmerController.getFarmerDetail
  );

  router.patch(
    '/:id',
    validateRequest({ params: idParamSchema, body: updateFarmerBodySchema }),
    farmerController.updateFarmer
  );

  router.patch(
    '/:id/status',
    authorize('admin'),
    validateRequest({ params: idParamSchema, body: updateFarmerStatusBodySchema }),
    farmerController.updateFarmerStatus
  );

  return router;
}
