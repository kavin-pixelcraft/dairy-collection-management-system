import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from './docs/openapi';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createApiV1Router } from './routes';

export interface AppOptions {
  clientOrigin: string;
  loginRateLimitMax?: number;
  refreshRateLimitMax?: number;
  changePasswordRateLimitMax?: number;
}

export function createApp(options: AppOptions): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.set('etag', false);

  app.use(helmet());
  app.use(
    cors({
      origin: options.clientOrigin.split(',').map((o) => o.trim()),
      credentials: true,
      exposedHeaders: ['Content-Disposition'],
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  if (process.env.NODE_ENV !== 'production') {
    const blockInProduction: express.RequestHandler = (req, res, next) => {
      if (process.env.NODE_ENV === 'production') {
        notFoundHandler(req, res, next);
        return;
      }
      next();
    };

    app.get('/api/v1/docs.json', blockInProduction, (_req, res) => {
      res.status(200).json(openApiSpec);
    });
    app.use('/api/v1/docs', blockInProduction, swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }

  app.use('/api/v1', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use(
    '/api/v1',
    createApiV1Router({
      loginRateLimitMax: options.loginRateLimitMax,
      refreshRateLimitMax: options.refreshRateLimitMax,
      changePasswordRateLimitMax: options.changePasswordRateLimitMax,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
