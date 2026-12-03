import { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/env';
import { UserRole } from '../constants';
import { User } from '../models';
import { ApiError } from '../utils/ApiError';
import { verifyAccessToken } from '../utils/jwt';

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw ApiError.unauthorized('Authentication token is required', 'AUTH_TOKEN_MISSING');
    }

    let payload;
    try {
      payload = verifyAccessToken(token, getEnv().JWT_ACCESS_SECRET);
    } catch {
      throw ApiError.unauthorized('Invalid or expired access token', 'AUTH_TOKEN_INVALID');
    }

    const user = await User.findById(payload.sub).select('+activeSessions');
    if (!user) {
      throw ApiError.unauthorized('User account no longer exists', 'USER_NOT_FOUND');
    }

    if (!user.isActive) {
      throw ApiError.forbidden('Account is deactivated', 'ACCOUNT_INACTIVE');
    }

    if (payload.tokenVersion !== user.tokenVersion) {
      throw ApiError.unauthorized('Session has been invalidated', 'TOKEN_VERSION_MISMATCH');
    }

    const now = new Date();
    const hasActiveSession = (user.activeSessions ?? []).some(
      (s) => s.sessionId === payload.sessionId && s.expiresAt > now
    );

    if (!hasActiveSession) {
      throw ApiError.unauthorized('Session has expired or been logged out', 'SESSION_REVOKED');
    }

    req.user = {
      id: String(user._id),
      dairyId: user.dairyId,
      role: user.role,
      sessionId: payload.sessionId,
      tokenVersion: user.tokenVersion,
    };
    req.tenantId = user.dairyId;
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    const payload = verifyAccessToken(token, getEnv().JWT_ACCESS_SECRET);
    const user = await User.findById(payload.sub).select('+activeSessions');
    if (
      user &&
      user.isActive &&
      payload.tokenVersion === user.tokenVersion &&
      (user.activeSessions ?? []).some(
        (s) => s.sessionId === payload.sessionId && s.expiresAt > new Date()
      )
    ) {
      req.user = {
        id: String(user._id),
        dairyId: user.dairyId,
        role: user.role,
        sessionId: payload.sessionId,
        tokenVersion: user.tokenVersion,
      };
      req.tenantId = user.dairyId;
    }
  } catch {
    // Intentionally ignore invalid/expired access token during optional auth (e.g. logout)
  }

  next();
}

export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(ApiError.unauthorized('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        ApiError.forbidden(
          'You do not have permission to perform this action',
          'INSUFFICIENT_PERMISSIONS'
        )
      );
      return;
    }

    next();
  };
}
