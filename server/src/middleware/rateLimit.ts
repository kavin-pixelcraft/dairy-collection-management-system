import rateLimit, { RateLimitRequestHandler } from 'express-rate-limit';

interface AuthRateLimiterOptions {
  maxRequests?: number;
  devDefaultMax: number;
  testDefaultMax: number;
  message: string;
}

function createAuthRateLimiter(options: AuthRateLimiterOptions): RateLimitRequestHandler {
  const defaultLimit =
    process.env.NODE_ENV === 'test' ? options.testDefaultMax : options.devDefaultMax;

  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options.maxRequests ?? defaultLimit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: options.message,
        code: 'RATE_LIMIT_EXCEEDED',
      });
    },
  });
}

export function createLoginRateLimiter(maxRequests?: number): RateLimitRequestHandler {
  return createAuthRateLimiter({
    maxRequests,
    devDefaultMax: 15,
    testDefaultMax: 100,
    message: 'Too many login attempts. Please try again later.',
  });
}

export function createRefreshRateLimiter(maxRequests?: number): RateLimitRequestHandler {
  return createAuthRateLimiter({
    maxRequests,
    devDefaultMax: 60,
    testDefaultMax: 100,
    message: 'Too many session refresh attempts. Please try again later.',
  });
}

export function createChangePasswordRateLimiter(maxRequests?: number): RateLimitRequestHandler {
  return createAuthRateLimiter({
    maxRequests,
    devDefaultMax: 10,
    testDefaultMax: 100,
    message: 'Too many password change attempts. Please try again later.',
  });
}
