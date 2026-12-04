import { env } from './config/env.js';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { closePools } from './db/pool.js';
import { logger } from './common/logger.js';
import { startEscalationWorker } from './modules/escalation/escalation.worker.js';

async function main() {
  await runMigrations();
  await runSeed();

  const worker = startEscalationWorker();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info('server_started', { port: env.PORT, variant: env.VARIANT });
  });

  const shutdown = async (signal) => {
    logger.info('shutdown_initiated', { signal });
    worker.stop();
    server.close(async () => {
      await closePools();
      logger.info('shutdown_complete');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch(async (err) => {
  logger.error('fatal_startup_error', { message: err instanceof Error ? err.message : String(err) });
  await closePools().catch(() => undefined);
  process.exit(1);
});
