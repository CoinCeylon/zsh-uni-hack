import { CardanoError } from './errors.js';
export const PREPROD_API = 'https://preprod.koios.rest/api/v1';
export interface PreprodConfig {
  readonly token?: string;
  readonly mnemonic: string;
  readonly relayerKeyHash: string;
}
export function readPreprodConfig(env: NodeJS.ProcessEnv = process.env): PreprodConfig {
  if (env.CARDANO_NETWORK !== 'Preprod') throw new CardanoError('CONFIGURATION', 'Cardano network must be Preprod');
  const token = env.KOIOS_API_TOKEN?.trim();
  const mnemonic = env.CARDANO_WALLET_MNEMONIC?.trim().replace(/\s+/g, ' ');
  if (!mnemonic || mnemonic.split(' ').length !== 24) throw new CardanoError('CONFIGURATION', '24-word testnet mnemonic required');
  const relayerKeyHash = env.CARDANO_RELAYER_KEY_HASH?.toLowerCase();
  if (!relayerKeyHash || !/^[a-f0-9]{56}$/.test(relayerKeyHash)) throw new CardanoError('CONFIGURATION', 'Configured relayer payment key hash required');
  return { ...(token ? { token } : {}), mnemonic, relayerKeyHash };
}
export function readValidatorCode(blueprint: unknown, title: string, parameterCount: number): string {
  const fail = () => new CardanoError('CONFIGURATION', `Missing or malformed Aiken blueprint validator: ${title}`);
  if (!blueprint || typeof blueprint !== 'object' || !('validators' in blueprint) || !Array.isArray(blueprint.validators)) throw fail();
  const matches = blueprint.validators.filter((value: unknown) => value !== null && typeof value === 'object' && 'title' in value && value.title === title);
  if (matches.length !== 1) throw fail();
  const entry = matches[0] as { compiledCode?: unknown; parameters?: unknown };
  if (typeof entry.compiledCode !== 'string' || !/^(?:[a-fA-F0-9]{2})+$/.test(entry.compiledCode) ||
      !Array.isArray(entry.parameters) || entry.parameters.length !== parameterCount) throw fail();
  return entry.compiledCode;
}
