import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = resolve(currentDir, '../..');
export const REPO_ROOT = resolve(BACKEND_ROOT, '..');

function loadRootEnv(): void {
  const rootEnvPath = resolve(REPO_ROOT, '.env');
  if (existsSync(rootEnvPath)) {
    dotenv.config({ path: rootEnvPath, override: false });
  }
}

const boolFlag = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => (val === undefined ? fallback : val === 'true'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1).default('sqlite:./cybershield.db'),
  SESSION_TTL_SECONDS: z.coerce.number().int().min(60).max(86400 * 7).default(3600),
  MIDNIGHT_MODE: z.enum(['live', 'mock']).default('mock'),
  MIDNIGHT_PROOF_SERVER_URL: z.string().url().default('http://localhost:6300'),
  MIDNIGHT_CONTRACT_ADDRESS: z.string().regex(/^[a-f0-9]{64}$/).or(z.literal('')).transform((value) => value || undefined).optional(),
  MIDNIGHT_ADMIN_SECRET: z.string().optional(),
  MIDNIGHT_MEMBER_SECRETS: z.string().optional(),
  CARDANO_MODE: z.enum(['live', 'mock']).default('mock'),
  CARDANO_BLUEPRINT_PATH: z.string().min(1).optional(),
  AI_ENGINE_MODE: z.enum(['live', 'mock']).default('mock'),
  AI_ENGINE_URL: z.string().url().default('http://localhost:8000'),
  AI_ENGINE_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(10000),
  ENABLE_DEMO_AUTH: boolFlag(true),
  ENABLE_DEMO_PROVER: boolFlag(true),
  RETRY_BASE_MS: z.coerce.number().int().min(100).max(300000).default(5000),
  MAX_CARDANO_RETRIES: z.coerce.number().int().min(0).max(20).default(5),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX_AUTH: z.coerce.number().int().min(5).default(60),
  RATE_LIMIT_MAX_SUBMIT: z.coerce.number().int().min(5).default(120),
  ADMIN_BOOTSTRAP_USERNAME: z.string().trim().min(3).max(40).optional(),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().min(12).max(128).optional(),
  ADMIN_BOOTSTRAP_EMAIL: z.string().email().max(200).optional(),
  CORS_ORIGIN: z.string().optional(),
});

export interface BackendConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly sqlitePath: string;
  readonly sessionTtlSeconds: number;
  readonly midnightMode: 'live' | 'mock';
  readonly midnightProofServerUrl: string;
  readonly midnightContractAddress?: string;
  readonly midnightAdminSecret?: string;
  readonly midnightMemberSecrets: string[];
  readonly cardanoMode: 'live' | 'mock';
  readonly cardanoBlueprintPath: string;
  readonly aiEngineMode: 'live' | 'mock';
  readonly aiEngineUrl: string;
  readonly aiEngineTimeoutMs: number;
  readonly enableDemoAuth: boolean;
  readonly enableDemoProver: boolean;
  readonly retryBaseMs: number;
  readonly maxCardanoRetries: number;
  readonly rateLimitWindowMs: number;
  readonly rateLimitMaxAuth: number;
  readonly rateLimitMaxSubmit: number;
  readonly adminBootstrap?: {
    readonly username: string;
    readonly password: string;
    readonly email: string;
  };
  readonly corsOrigin?: string;
}

export function resolveSqlitePath(databaseUrl: string): string {
  const raw = databaseUrl.startsWith('sqlite:') ? databaseUrl.slice('sqlite:'.length) : databaseUrl;
  if (raw === ':memory:') return ':memory:';
  return isAbsolute(raw) ? raw : resolve(BACKEND_ROOT, raw);
}

export function loadConfig(sourceEnv: NodeJS.ProcessEnv = process.env): BackendConfig {
  if (sourceEnv === process.env) {
    loadRootEnv();
  }
  const parsed = envSchema.parse(sourceEnv);
  const blueprintCandidate = parsed.CARDANO_BLUEPRINT_PATH ?? resolve(REPO_ROOT, 'contracts-cardano/plutus.json');
  const cardanoBlueprintPath = isAbsolute(blueprintCandidate)
    ? blueprintCandidate
    : resolve(BACKEND_ROOT, blueprintCandidate);

  const memberSecrets = (parsed.MIDNIGHT_MEMBER_SECRETS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const hasBootstrap =
    Boolean(parsed.ADMIN_BOOTSTRAP_USERNAME) &&
    Boolean(parsed.ADMIN_BOOTSTRAP_PASSWORD) &&
    Boolean(parsed.ADMIN_BOOTSTRAP_EMAIL);

  const demoAllowed = parsed.NODE_ENV !== 'production' &&
    [parsed.MIDNIGHT_MODE, parsed.CARDANO_MODE, parsed.AI_ENGINE_MODE].every((mode) => mode === 'mock');

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    sqlitePath: resolveSqlitePath(parsed.DATABASE_URL),
    sessionTtlSeconds: parsed.SESSION_TTL_SECONDS,
    midnightMode: parsed.MIDNIGHT_MODE,
    midnightProofServerUrl: parsed.MIDNIGHT_PROOF_SERVER_URL,
    midnightContractAddress: parsed.MIDNIGHT_CONTRACT_ADDRESS,
    midnightAdminSecret: parsed.MIDNIGHT_ADMIN_SECRET,
    midnightMemberSecrets: memberSecrets,
    cardanoMode: parsed.CARDANO_MODE,
    cardanoBlueprintPath,
    aiEngineMode: parsed.AI_ENGINE_MODE,
    aiEngineUrl: parsed.AI_ENGINE_URL.replace(/\/$/, ''),
    aiEngineTimeoutMs: parsed.AI_ENGINE_TIMEOUT_MS,
    enableDemoAuth: demoAllowed && parsed.ENABLE_DEMO_AUTH,
    enableDemoProver: demoAllowed && parsed.ENABLE_DEMO_PROVER,
    retryBaseMs: parsed.RETRY_BASE_MS,
    maxCardanoRetries: parsed.MAX_CARDANO_RETRIES,
    rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
    rateLimitMaxAuth: parsed.RATE_LIMIT_MAX_AUTH,
    rateLimitMaxSubmit: parsed.RATE_LIMIT_MAX_SUBMIT,
    adminBootstrap: hasBootstrap
      ? {
          username: parsed.ADMIN_BOOTSTRAP_USERNAME!,
          password: parsed.ADMIN_BOOTSTRAP_PASSWORD!,
          email: parsed.ADMIN_BOOTSTRAP_EMAIL!,
        }
      : undefined,
    corsOrigin: parsed.CORS_ORIGIN,
  };
}
