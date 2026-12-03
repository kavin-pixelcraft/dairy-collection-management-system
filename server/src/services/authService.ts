import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { Types } from 'mongoose';
import { getEnv } from '../config/env';
import { UserRole } from '../constants';
import { IUserDocument, User } from '../models';
import { ApiError } from '../utils/ApiError';
import { sha256Hex } from '../utils/crypto';
import {
  JwtConfig,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/jwt';
import {
  ChangePasswordBody,
  CreateUserBody,
  LoginBody,
  UpdateProfileBody,
} from '../validators/authValidator';

const BCRYPT_ROUNDS = 12;
const MAX_ACTIVE_SESSIONS = 10;

export interface SanitizedUser {
  id: string;
  dairyId: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
}

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: SanitizedUser;
}

function getJwtConfig(): JwtConfig {
  const env = getEnv();
  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  };
}

export function sanitizeUser(user: IUserDocument): SanitizedUser {
  return {
    id: String(user._id),
    dairyId: String(user.dairyId),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    ...(user.lastLoginAt ? { lastLoginAt: user.lastLoginAt } : {}),
    createdAt: user.createdAt,
  };
}

export async function login(
  dairyId: Types.ObjectId,
  input: LoginBody,
  userAgent?: string
): Promise<AuthSessionResult> {
  const user = await User.findOne({ dairyId, email: input.email }).select(
    '+passwordHash +activeSessions'
  );

  if (!user) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordValid) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw ApiError.forbidden('Account is deactivated. Contact an administrator.', 'ACCOUNT_INACTIVE');
  }

  const now = new Date();
  const validSessions = (user.activeSessions ?? []).filter((s) => s.expiresAt > now);
  const trimmedSessions =
    validSessions.length >= MAX_ACTIVE_SESSIONS
      ? validSessions.slice(-(MAX_ACTIVE_SESSIONS - 1))
      : validSessions;

  const sessionId = crypto.randomUUID();
  const jwtConfig = getJwtConfig();

  const accessToken = signAccessToken(
    {
      sub: String(user._id),
      dairyId: String(user.dairyId),
      role: user.role,
      sessionId,
      tokenVersion: user.tokenVersion,
    },
    jwtConfig
  );

  const { token: refreshToken, expiresAt: refreshExpiresAt } = signRefreshToken(
    {
      sub: String(user._id),
      dairyId: String(user.dairyId),
      sessionId,
      tokenVersion: user.tokenVersion,
    },
    jwtConfig
  );

  trimmedSessions.push({
    sessionId,
    tokenHash: sha256Hex(refreshToken),
    expiresAt: refreshExpiresAt,
    ...(userAgent ? { userAgent: userAgent.slice(0, 300) } : {}),
    createdAt: now,
  });

  user.activeSessions = trimmedSessions;
  user.lastLoginAt = now;
  await user.save();

  return {
    accessToken,
    refreshToken,
    refreshExpiresAt,
    user: sanitizeUser(user),
  };
}

export async function refreshSession(
  rawRefreshToken: string,
  userAgent?: string
): Promise<AuthSessionResult> {
  if (!rawRefreshToken) {
    throw ApiError.unauthorized('Refresh token is missing', 'REFRESH_TOKEN_MISSING');
  }

  const jwtConfig = getJwtConfig();
  let payload;
  try {
    payload = verifyRefreshToken(rawRefreshToken, jwtConfig.refreshSecret);
  } catch {
    throw ApiError.unauthorized('Invalid or expired refresh token', 'REFRESH_TOKEN_INVALID');
  }

  const user = await User.findById(payload.sub).select('+activeSessions');
  if (!user) {
    throw ApiError.unauthorized('Session is no longer valid', 'SESSION_INVALID');
  }

  if (!user.isActive) {
    throw ApiError.forbidden('Account is deactivated. Contact an administrator.', 'ACCOUNT_INACTIVE');
  }

  if (payload.tokenVersion !== user.tokenVersion) {
    throw ApiError.unauthorized('Session has been invalidated', 'TOKEN_VERSION_MISMATCH');
  }

  const now = new Date();
  const sessionIndex = (user.activeSessions ?? []).findIndex(
    (s) => s.sessionId === payload.sessionId && s.expiresAt > now
  );

  if (sessionIndex === -1) {
    throw ApiError.unauthorized('Session expired or logged out', 'SESSION_REVOKED');
  }

  const existingSession = user.activeSessions[sessionIndex]!;
  if (existingSession.tokenHash !== sha256Hex(rawRefreshToken)) {
    // Possible refresh token reuse — revoke this session immediately
    user.activeSessions = user.activeSessions.filter((s) => s.sessionId !== payload.sessionId);
    await user.save();
    throw ApiError.unauthorized('Refresh token reuse detected. Please log in again.', 'TOKEN_REUSE');
  }

  const accessToken = signAccessToken(
    {
      sub: String(user._id),
      dairyId: String(user.dairyId),
      role: user.role,
      sessionId: payload.sessionId,
      tokenVersion: user.tokenVersion,
    },
    jwtConfig
  );

  const { token: newRefreshToken, expiresAt: newRefreshExpiresAt } = signRefreshToken(
    {
      sub: String(user._id),
      dairyId: String(user.dairyId),
      sessionId: payload.sessionId,
      tokenVersion: user.tokenVersion,
    },
    jwtConfig
  );

  user.activeSessions[sessionIndex] = {
    sessionId: payload.sessionId,
    tokenHash: sha256Hex(newRefreshToken),
    expiresAt: newRefreshExpiresAt,
    ...(userAgent ? { userAgent: userAgent.slice(0, 300) } : existingSession.userAgent ? { userAgent: existingSession.userAgent } : {}),
    createdAt: existingSession.createdAt,
  };
  await user.save();

  return {
    accessToken,
    refreshToken: newRefreshToken,
    refreshExpiresAt: newRefreshExpiresAt,
    user: sanitizeUser(user),
  };
}

export async function logout(params: {
  userId?: string;
  sessionId?: string;
  rawRefreshToken?: string;
}): Promise<void> {
  let targetUserId = params.userId;
  let targetSessionId = params.sessionId;

  if ((!targetUserId || !targetSessionId) && params.rawRefreshToken) {
    try {
      const payload = verifyRefreshToken(params.rawRefreshToken, getJwtConfig().refreshSecret);
      targetUserId = targetUserId ?? payload.sub;
      targetSessionId = targetSessionId ?? payload.sessionId;
    } catch {
      // Ignore invalid cookie on logout — cookie will still be cleared by controller
      return;
    }
  }

  if (!targetUserId || !targetSessionId) {
    return;
  }

  await User.updateOne(
    { _id: targetUserId },
    { $pull: { activeSessions: { sessionId: targetSessionId } } }
  );
}

export async function getCurrentUser(userId: string): Promise<SanitizedUser> {
  const user = await User.findById(userId);
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }
  return sanitizeUser(user);
}

export async function changePassword(userId: string, input: ChangePasswordBody): Promise<void> {
  const user = await User.findById(userId).select('+passwordHash +activeSessions');
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }

  const currentValid = await bcrypt.compare(input.currentPassword, user.passwordHash);
  if (!currentValid) {
    throw ApiError.unauthorized('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
  }

  if (input.currentPassword === input.newPassword) {
    throw ApiError.badRequest(
      'New password must be different from your current password',
      undefined,
      'SAME_PASSWORD'
    );
  }

  user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
  user.tokenVersion += 1;
  user.activeSessions = [];
  await user.save();
}

export async function listUsers(dairyId: Types.ObjectId): Promise<SanitizedUser[]> {
  const users = await User.find({ dairyId }).sort({ createdAt: -1 });
  return users.map(sanitizeUser);
}

export async function createUser(
  dairyId: Types.ObjectId,
  input: CreateUserBody
): Promise<SanitizedUser> {
  const existing = await User.findOne({ dairyId, email: input.email });
  if (existing) {
    throw ApiError.conflict('A user with this email already exists', 'EMAIL_ALREADY_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const created = await User.create({
    dairyId,
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
    isActive: true,
    tokenVersion: 0,
  });

  return sanitizeUser(created);
}

export async function updateOwnProfile(
  dairyId: Types.ObjectId,
  userId: string,
  input: UpdateProfileBody
): Promise<SanitizedUser> {
  const user = await User.findOne({ _id: userId, dairyId });
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }

  if (input.email !== undefined && input.email !== user.email) {
    const duplicate = await User.findOne({
      dairyId,
      email: input.email,
      _id: { $ne: user._id },
    })
      .select('_id')
      .lean();
    if (duplicate) {
      throw ApiError.conflict('A user with this email already exists', 'EMAIL_ALREADY_EXISTS');
    }
    user.email = input.email;
  }

  if (input.name !== undefined) {
    user.name = input.name;
  }

  await user.save();
  return sanitizeUser(user);
}

export async function updateUserStatus(
  dairyId: Types.ObjectId,
  actorUserId: string,
  targetUserId: string,
  isActive: boolean
): Promise<SanitizedUser> {
  if (actorUserId === targetUserId && !isActive) {
    throw ApiError.unprocessable('You cannot deactivate your own account', undefined, 'SELF_DEACTIVATE');
  }

  const user = await User.findOne({ _id: targetUserId, dairyId }).select('+activeSessions');
  if (!user) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }

  user.isActive = isActive;
  if (!isActive) {
    user.tokenVersion += 1;
    user.activeSessions = [];
  }
  await user.save();

  return sanitizeUser(user);
}
