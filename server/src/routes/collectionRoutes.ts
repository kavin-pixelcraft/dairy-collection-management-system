import { Router } from 'express';
import * as collectionController from '../controllers/collectionController';
import { authenticate, authorize } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { idParamSchema } from '../validators/common';
import {
  createCollectionBodySchema,
  listCollectionsQuerySchema,
  quoteCollectionQuerySchema,
  updateCollectionBodySchema,
  voidCollectionBodySchema,
} from '../validators/collectionValidator';

export function createCollectionRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validateRequest({ query: listCollectionsQuerySchema }),
    collectionController.listCollections
  );

  router.get(
    '/quote',
    validateRequest({ query: quoteCollectionQuerySchema }),
    collectionController.quoteCollection
  );

  router.get('/rates-status', collectionController.getRatesStatus);

  router.post(
    '/init-default-rates',
    authorize('admin'),
    collectionController.initDefaultRates
  );

  router.post(
    '/',
    validateRequest({ body: createCollectionBodySchema }),
    collectionController.createCollection
  );

  router.get(
    '/:id',
    validateRequest({ params: idParamSchema }),
    collectionController.getCollectionById
  );

  router.patch(
    '/:id',
    validateRequest({ params: idParamSchema, body: updateCollectionBodySchema }),
    collectionController.updateCollection
  );

  router.patch(
    '/:id/void',
    authorize('admin'),
    validateRequest({ params: idParamSchema, body: voidCollectionBodySchema }),
    collectionController.voidCollection
  );

  return router;
}
