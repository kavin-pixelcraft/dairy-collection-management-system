import { Router } from 'express';
import mongoose from 'mongoose';
import { sendSuccess } from '../utils/ApiResponse';
import { createAuthRouter } from './authRoutes';
import { createCollectionRouter } from './collectionRoutes';
import { createDashboardRouter } from './dashboardRoutes';
import { createFarmerRouter } from './farmerRoutes';
import { createPaymentRouter } from './paymentRoutes';
import { createRateRouter } from './rateRoutes';
import { createReportRouter } from './reportRoutes';
import { createSettingsRouter } from './settingsRoutes';

export interface ApiRouterOptions {
  loginRateLimitMax?: number;
  refreshRateLimitMax?: number;
  changePasswordRateLimitMax?: number;
}

export function createApiV1Router(options: ApiRouterOptions = {}): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const readyState = mongoose.connection.readyState;
    const dbStatus =
      readyState === 1
        ? 'connected'
        : readyState === 2
          ? 'connecting'
          : 'disconnected';

    return sendSuccess(res, 200, 'Service is healthy', {
      status: 'ok',
      database: dbStatus,
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
    });
  });

  router.use('/auth', createAuthRouter(options));
  router.use('/dashboard', createDashboardRouter());
  router.use('/farmers', createFarmerRouter());
  router.use('/collections', createCollectionRouter());
  router.use('/rates', createRateRouter());
  router.use('/payments', createPaymentRouter());
  router.use('/reports', createReportRouter());
  router.use('/settings', createSettingsRouter());

  return router;
}

export default createApiV1Router();
