import { createCardanoClient, type AnchorStore, type CardanoClient } from './anchor.js';
export { createCardanoClient, MemoryAnchorStore } from './anchor.js';
export type { AnchorStore, AnchorRecord, AnchorStatus, AnchorTransport, CardanoClient, SignedAnchor } from './anchor.js';
export { CardanoError } from './errors.js';
export type { CardanoErrorCode } from './errors.js';
export type { AnchorCommitmentInput, AnchoringReceipt, ThreatCategory, PreparedCommitment } from './types.js';
export { generateSalt, prepareCommitment } from './commitment.js';
export { validateReceipt } from './receipt.js';
/** Inject backend-owned durable storage; no secrets or blueprint are bundled. */
export async function createPreprodClient(blueprint: unknown, store: AnchorStore, env: NodeJS.ProcessEnv = process.env): Promise<CardanoClient> {
  const { createLucidTransport } = await import('./lucid-transport.js');
  return createCardanoClient(await createLucidTransport(blueprint, env), store);
}
