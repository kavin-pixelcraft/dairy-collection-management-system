import { Router } from 'express';
import * as settingsController from '../controllers/settingsController';
import { authenticate, authorize } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { updateDairySettingsBodySchema } from '../validators/settingsValidator';

export function createSettingsRouter(): Router {
  const router = Router();

  router.use(authenticate, authorize('admin'));

  router.get('/', settingsController.getSettings);

  router.patch(
    '/',
    validateRequest({ body: updateDairySettingsBodySchema }),
    settingsController.updateSettings
  );

  return router;
}
