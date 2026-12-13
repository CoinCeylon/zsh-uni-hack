import type { DatabaseSync } from 'node:sqlite';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createAiEngineAdapter, type AiEngineAdapter } from './adapters/ai-engine.js';
import { CardanoServiceAdapter, type CardanoSettlementAdapter } from './adapters/cardano.js';
import { createMidnightVerifier, type MidnightVerifier } from './adapters/midnight.js';
import type { BackendConfig } from './config/env.js';
import { logger } from './config/logger.js';
import { SqliteAnchorStore } from './db/anchor-store.js';
import { openDatabase } from './db/database.js';
import { AccountRepository, IntelligenceRepository } from './db/repositories.js';
import { createOnboardingRouter } from './routes/onboarding-routes.js';
import { createAuthRouter } from './routes/auth-routes.js';
import {
  attachAuthContext,
  createAuthRateLimiter,
  createSubmitRateLimiter,
  sameOriginGuard,
  securityHeaders,
} from './routes/middleware.js';
import { createThreatRouter } from './routes/threat-routes.js';
import { createStageSchemaValidator } from './schemas/schema-validator.js';
import { AuthService } from './services/auth-service.js';
import { ThreatOrchestrator } from './services/orchestrator.js';
import { AlertsBroadcaster } from './ws/alerts-ws.js';

export interface BackendRuntime {
  readonly app: Express;
  readonly db: DatabaseSync;
  readonly authService: AuthService;
  readonly orchestrator: ThreatOrchestrator;
  readonly broadcaster: AlertsBroadcaster;
  readonly accounts: AccountRepository;
  readonly intelligence: IntelligenceRepository;
  readonly close: () => Promise<void>;
}

export interface CreateAppOverrides {
  readonly midnight?: MidnightVerifier;
  readonly aiEngine?: AiEngineAdapter;
  readonly cardano?: CardanoSettlementAdapter;
}

export async function createBackendApp(
  config: BackendConfig,
  overrides: CreateAppOverrides = {}
): Promise<BackendRuntime> {
  const db = openDatabase(config.sqlitePath);
  const accounts = new AccountRepository(db);
  const intelligence = new IntelligenceRepository(db);
  const anchorStore = new SqliteAnchorStore(db);
  const validator = createStageSchemaValidator();

  const authService = new AuthService(accounts, config);
  authService.bootstrapAdminIfNeeded();

  const midnight = overrides.midnight ?? (await createMidnightVerifier(config, intelligence));
  const aiEngine = overrides.aiEngine ?? createAiEngineAdapter(config, validator);
  const cardano =
    overrides.cardano ?? (await CardanoServiceAdapter.create(config, anchorStore));

  const broadcaster = new AlertsBroadcaster();
  const orchestrator = new ThreatOrchestrator(
    config,
    intelligence,
    validator,
    midnight,
    aiEngine,
    cardano,
    (warning) => broadcaster.broadcastWarning(warning)
  );

  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(sameOriginGuard(config));
  app.use(express.json({ limit: '256kb' }));
  const attachAuth = attachAuthContext(authService);
  app.use((req, res, next) => {
    if (req.path === '/api/threats/submit' || req.path === '/api/midnight/membership') return next();
    return attachAuth(req, res, next);
  });

  app.use('/api/join-requests', createAuthRateLimiter(config));
  app.use('/api/auth', createAuthRateLimiter(config));
  app.use('/api/demo', createAuthRateLimiter(config));
  app.use('/api/threats/submit', createSubmitRateLimiter(config));

  app.use('/api', createOnboardingRouter(db, authService, intelligence, midnight));
  app.use('/api', createAuthRouter(authService, config.enableDemoAuth));
  app.use(
    '/api',
    createThreatRouter({
      config,
      accounts,
      repo: intelligence,
      orchestrator,
      midnight,
      aiEngine,
      cardano,
    })
  );

  app.use((_req, res) => {
    res.status(404).json({ error: 'Resource unavailable.' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof SyntaxError && 'status' in error) {
      res.status(400).json({ error: 'Invalid JSON payload.' });
      return;
    }
    logger.error(
      { error: error instanceof Error ? error.message : 'Unexpected server error' },
      'Unhandled backend error'
    );
    res.status(500).json({ error: 'An internal error occurred.' });
  });

  return {
    app,
    db,
    authService,
    orchestrator,
    broadcaster,
    accounts,
    intelligence,
    close: async () => {
      orchestrator.shutdown();
      broadcaster.close();
      try {
        await orchestrator.drain();
        await midnight.shutdown?.();
      } finally {
        db.close();
      }
    },
  };
}
