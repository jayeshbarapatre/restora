import 'dotenv/config';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { disconnectPrisma, getPrismaClient } from './db/prisma.js';

async function bootstrap() {
  const env = parseEnv(process.env);
  const logger = createLogger(env.LOG_LEVEL, env.APP_NAME);
  const prisma = getPrismaClient(env.DATABASE_URL);

  await prisma.$connect();

  const app = createApp({ env, prisma });
  const server = app.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'Restora API listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down Restora API');
    server.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Failed to start Restora API:', err);
  process.exit(1);
});
