import { createServer } from 'node:http';
import { createBackendApp } from './app.js';
import { loadConfig } from './config/env.js';
import { logger } from './config/logger.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const runtime = await createBackendApp(config);
  const server = createServer(runtime.app);

  runtime.broadcaster.attach(server, runtime.authService);
  await runtime.orchestrator.recoverPendingSubmissions();

  server.listen(config.port, () => {
    logger.info(
      {
        port: config.port,
        midnightMode: config.midnightMode,
        cardanoMode: config.cardanoMode,
        aiEngineMode: config.aiEngineMode,
      },
      'CyberShield Exchange Backend listening'
    );
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down CyberShield Exchange Backend');
    try {
      await Promise.all([
        new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
        runtime.close(),
      ]);
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error) }, 'Backend shutdown failed');
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  logger.error(
    { error: error instanceof Error ? error.message : String(error) },
    'Fatal startup error'
  );
  process.exit(1);
});
