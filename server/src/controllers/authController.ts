import { CookieOptions, Request, Response } from 'express';
import { getEnv } from '../config/env';
import * as authService from '../services/authService';
import { ApiError } from '../utils/ApiError';
import { sendSuccess } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import {
  ChangePasswordBody,
  CreateUserBody,
  LoginBody,
  UpdateProfileBody,
  UpdateUserStatusBody,
} from '../validators/authValidator';

export const REFRESH_COOKIE_NAME = 'dairy_refresh_token';

function buildRefreshCookieOptions(expiresAt?: Date): CookieOptions {
  const isProd = getEnv().NODE_ENV === 'production';
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/api/v1/auth',
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

export const login = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenantId) {
    throw ApiError.unprocessable('Dairy tenant context missing', undefined, 'TENANT_MISSING');
  }

  const body = req.body as LoginBody;
  const userAgent = req.get('user-agent');
  const result = await authService.login(req.tenantId, body, userAgent);

  res.cookie(
    REFRESH_COOKIE_NAME,
    result.refreshToken,
    buildRefreshCookieOptions(result.refreshExpiresAt)
  );

  return sendSuccess(res, 200, 'Logged in successfully', {
    accessToken: result.accessToken,
    user: result.user,
  });
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (!rawRefreshToken) {
    throw ApiError.unauthorized('Refresh token cookie is missing', 'REFRESH_TOKEN_MISSING');
  }

  const userAgent = req.get('user-agent');
  const result = await authService.refreshSession(rawRefreshToken, userAgent);

  res.cookie(
    REFRESH_COOKIE_NAME,
    result.refreshToken,
    buildRefreshCookieOptions(result.refreshExpiresAt)
  );

  return sendSuccess(res, 200, 'Session refreshed', {
    accessToken: result.accessToken,
    user: result.user,
  });
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;

  await authService.logout({
    userId: req.user?.id,
    sessionId: req.user?.sessionId,
    rawRefreshToken,
  });

  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieOptions());

  return sendSuccess(res, 200, 'Logged out successfully', null);
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const user = await authService.getCurrentUser(req.user.id);
  return sendSuccess(res, 200, 'Current user retrieved', user);
});

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const updated = await authService.updateOwnProfile(
    req.user.dairyId,
    req.user.id,
    req.body as UpdateProfileBody
  );
  return sendSuccess(res, 200, 'Profile updated successfully', updated);
});

export const changePassword = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  await authService.changePassword(req.user.id, req.body as ChangePasswordBody);
  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieOptions());

  return sendSuccess(
    res,
    200,
    'Password updated successfully. Please log in again with your new password.',
    null
  );
});

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const users = await authService.listUsers(req.user.dairyId);
  return sendSuccess(res, 200, 'Users retrieved', users);
});

export const createUser = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const user = await authService.createUser(req.user.dairyId, req.body as CreateUserBody);
  return sendSuccess(res, 201, 'User created successfully', user);
});

export const updateUserStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const targetUserId = String(req.params.id);
  const { isActive } = req.body as UpdateUserStatusBody;
  const user = await authService.updateUserStatus(
    req.user.dairyId,
    req.user.id,
    targetUserId,
    isActive
  );

  return sendSuccess(res, 200, 'User status updated', user);
});
