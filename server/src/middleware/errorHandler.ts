import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const isProd = process.env.NODE_ENV === 'production';

  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      code: err.code,
      ...(err.details ? { errors: err.details } : {}),
      ...(!isProd && err.stack ? { stack: err.stack } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      errors: err.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    res.status(400).json({
      success: false,
      message: 'Database validation failed',
      code: 'MONGOOSE_VALIDATION_ERROR',
      errors: details,
    });
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({
      success: false,
      message: `Invalid identifier for ${err.path}`,
      code: 'INVALID_ID',
    });
    return;
  }

  if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: number }).code === 11000) {
    const keyPattern = (err as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
    res.status(409).json({
      success: false,
      message: 'A duplicate record already exists',
      code: 'DUPLICATE_KEY',
      errors: Object.keys(keyPattern).map((field) => ({
        field,
        message: `Duplicate value for ${field}`,
      })),
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      success: false,
      message: 'Malformed JSON request payload',
      code: 'INVALID_JSON',
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    (('status' in err && (err as { status?: number }).status === 413) ||
      ('type' in err && (err as { type?: string }).type === 'entity.too.large'))
  ) {
    res.status(413).json({
      success: false,
      message: 'Request payload exceeds maximum allowed size (1 MB)',
      code: 'PAYLOAD_TOO_LARGE',
    });
    return;
  }

  const fallbackMessage =
    !isProd && err instanceof Error ? err.message : 'An unexpected internal error occurred';

  res.status(500).json({
    success: false,
    message: fallbackMessage,
    code: 'INTERNAL_SERVER_ERROR',
    ...(!isProd && err instanceof Error && err.stack ? { stack: err.stack } : {}),
  });
}
