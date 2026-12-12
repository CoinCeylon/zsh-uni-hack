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

  const shutdown = () => {
    logger.info('Shutting down CyberShield Exchange Backend');
    runtime.close();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  logger.error(
    { error: error instanceof Error ? error.message : String(error) },
    'Fatal startup error'
  );
  process.exit(1);
});
