import { createApp } from './app';
import { connectDatabase, disconnectDatabase, sanitizeMongoUri } from './config/database';
import { getEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = getEnv();

  await connectDatabase(env.MONGODB_URI);
  console.log(`[db] Connected to MongoDB (${sanitizeMongoUri(env.MONGODB_URI)})`);

  const app = createApp({ clientOrigin: env.CLIENT_ORIGIN });

  const server = app.listen(env.PORT, () => {
    console.log(`[server] Running in ${env.NODE_ENV} mode on port ${env.PORT}`);
    if (env.NODE_ENV !== 'production') {
      console.log(`[docs] Swagger UI available at http://localhost:${env.PORT}/api/v1/docs`);
    }
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[server] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await disconnectDatabase();
      console.log('[db] Disconnected cleanly.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[startup] Fatal error: ${message}`);
  process.exit(1);
});
