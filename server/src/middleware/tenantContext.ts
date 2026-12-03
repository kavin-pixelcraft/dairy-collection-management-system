import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { DairySettings } from '../models';
import { ApiError } from '../utils/ApiError';

let cachedSingleTenantId: Types.ObjectId | null = null;

export function clearTenantContextCache(): void {
  cachedSingleTenantId = null;
}

/**
 * Resolves the active DairySettings ID for Version 1 single-dairy mode,
 * keeping all downstream services explicitly scoped by dairyId for future multi-tenant SaaS support.
 */
export async function resolveTenantContext(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (req.user?.dairyId) {
      req.tenantId = req.user.dairyId;
      next();
      return;
    }

    if (!cachedSingleTenantId) {
      const settings = await DairySettings.findOne().select('_id').lean();
      if (!settings?._id) {
        next(
          ApiError.unprocessable(
            'Dairy business has not been initialized yet. Run the admin bootstrap script first.',
            undefined,
            'TENANT_NOT_INITIALIZED'
          )
        );
        return;
      }
      cachedSingleTenantId = settings._id as Types.ObjectId;
    }

    req.tenantId = cachedSingleTenantId;
    next();
  } catch (error) {
    next(error);
  }
}
