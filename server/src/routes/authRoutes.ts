import { Router } from 'express';
import * as authController from '../controllers/authController';
import {
  authenticate,
  authorize,
  optionalAuthenticate,
} from '../middleware/auth';
import {
  createChangePasswordRateLimiter,
  createLoginRateLimiter,
  createRefreshRateLimiter,
} from '../middleware/rateLimit';
import { resolveTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validate';
import {
  changePasswordBodySchema,
  createUserBodySchema,
  loginBodySchema,
  updateProfileBodySchema,
  updateUserStatusBodySchema,
} from '../validators/authValidator';
import { idParamSchema } from '../validators/common';

export interface AuthRouterOptions {
  loginRateLimitMax?: number;
  refreshRateLimitMax?: number;
  changePasswordRateLimitMax?: number;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const loginLimiter = createLoginRateLimiter(options.loginRateLimitMax);
  const refreshLimiter = createRefreshRateLimiter(options.refreshRateLimitMax);
  const changePasswordLimiter = createChangePasswordRateLimiter(options.changePasswordRateLimitMax);

  router.post(
    '/login',
    loginLimiter,
    resolveTenantContext,
    validateRequest({ body: loginBodySchema }),
    authController.login
  );

  router.post('/refresh', refreshLimiter, authController.refresh);

  router.post('/logout', optionalAuthenticate, authController.logout);

  router.get('/me', authenticate, authController.me);

  router.patch(
    '/profile',
    authenticate,
    authorize('admin'),
    validateRequest({ body: updateProfileBodySchema }),
    authController.updateProfile
  );

  router.patch(
    '/change-password',
    authenticate,
    changePasswordLimiter,
    validateRequest({ body: changePasswordBodySchema }),
    authController.changePassword
  );

  router.get('/users', authenticate, authorize('admin'), authController.listUsers);

  router.post(
    '/users',
    authenticate,
    authorize('admin'),
    validateRequest({ body: createUserBodySchema }),
    authController.createUser
  );

  router.patch(
    '/users/:id/status',
    authenticate,
    authorize('admin'),
    validateRequest({ params: idParamSchema, body: updateUserStatusBodySchema }),
    authController.updateUserStatus
  );

  return router;
}
