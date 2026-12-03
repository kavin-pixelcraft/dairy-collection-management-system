import crypto from 'crypto';
import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { UserRole } from '../constants';

export interface AccessTokenPayload {
  sub: string;
  dairyId: string;
  role: UserRole;
  sessionId: string;
  tokenVersion: number;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  dairyId: string;
  sessionId: string;
  tokenVersion: number;
  type: 'refresh';
}

export interface JwtConfig {
  accessSecret: string;
  refreshSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
}

export function signAccessToken(
  payload: Omit<AccessTokenPayload, 'type'>,
  config: Pick<JwtConfig, 'accessSecret' | 'accessExpiresIn'>
): string {
  const options: SignOptions = {
    expiresIn: config.accessExpiresIn as SignOptions['expiresIn'],
    jwtid: crypto.randomUUID(),
  };
  return jwt.sign({ ...payload, type: 'access' }, config.accessSecret, options);
}

export function signRefreshToken(
  payload: Omit<RefreshTokenPayload, 'type'>,
  config: Pick<JwtConfig, 'refreshSecret' | 'refreshExpiresIn'>
): { token: string; expiresAt: Date } {
  const options: SignOptions = {
    expiresIn: config.refreshExpiresIn as SignOptions['expiresIn'],
    jwtid: crypto.randomUUID(),
  };
  const token = jwt.sign({ ...payload, type: 'refresh' }, config.refreshSecret, options);
  const decoded = jwt.decode(token) as JwtPayload | null;
  const expiresAt = decoded?.exp
    ? new Date(decoded.exp * 1000)
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return { token, expiresAt };
}

export function verifyAccessToken(token: string, accessSecret: string): AccessTokenPayload {
  const decoded = jwt.verify(token, accessSecret) as JwtPayload & Partial<AccessTokenPayload>;
  if (
    decoded.type !== 'access' ||
    !decoded.sub ||
    !decoded.dairyId ||
    !decoded.role ||
    !decoded.sessionId ||
    typeof decoded.tokenVersion !== 'number'
  ) {
    throw new Error('Invalid access token payload');
  }
  return decoded as AccessTokenPayload;
}

export function verifyRefreshToken(token: string, refreshSecret: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, refreshSecret) as JwtPayload & Partial<RefreshTokenPayload>;
  if (
    decoded.type !== 'refresh' ||
    !decoded.sub ||
    !decoded.dairyId ||
    !decoded.sessionId ||
    typeof decoded.tokenVersion !== 'number'
  ) {
    throw new Error('Invalid refresh token payload');
  }
  return decoded as RefreshTokenPayload;
}
