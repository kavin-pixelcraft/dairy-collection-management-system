import { Router } from 'express';
import * as dashboardController from '../controllers/dashboardController';
import { authenticate } from '../middleware/auth';

export function createDashboardRouter(): Router {
  const router = Router();

  router.get('/summary', authenticate, dashboardController.getSummary);

  return router;
}
