import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  CardanoError,
  createCardanoClient,
  createPreprodClient,
  type AnchorCommitmentInput,
  type AnchorStore,
  type AnchorTransport,
  type AnchoringReceipt,
  type CardanoClient,
} from '@cybershield/cardano-settlement';
import type { BackendConfig } from '../config/env.js';

export interface CardanoHealthStatus {
  readonly status: 'ok' | 'unavailable';
  readonly mode: 'live' | 'mock';
}

export interface CardanoAnchorResult {
  readonly receipt: AnchoringReceipt;
  readonly isDemo: boolean;
}

export interface CardanoSettlementAdapter {
  readonly isDemo: boolean;
  anchor(input: AnchorCommitmentInput): Promise<CardanoAnchorResult>;
  verifyReceipt(receipt: AnchoringReceipt): Promise<boolean>;
  checkHealth(): Promise<CardanoHealthStatus>;
}

function createSyntheticTransport(): AnchorTransport {
  const confirmed = new Map<string, string>();
  return {
    async build(commitment) {
      const txHash = createHash('sha256')
        .update(`mock-cardano:${commitment.submissionId}:${commitment.iocCommitment}:${commitment.zkNullifier}`)
        .digest('hex');
      return { txHash, cbor: '84a400' };
    },
    async submit(signed) {
      confirmed.set(signed.txHash, new Date().toISOString());
    },
    async inspect(txHash) {
      const anchoredAt = confirmed.get(txHash);
      return anchoredAt ? { status: 'confirmed', anchoredAt } : { status: 'pending' };
    },
    async health() {
      return true;
    },
  };
}

export class CardanoServiceAdapter implements CardanoSettlementAdapter {
  private constructor(
    private readonly client: CardanoClient,
    readonly isDemo: boolean
  ) {}

  static async create(
    config: BackendConfig,
    store: AnchorStore,
    customTransport?: AnchorTransport
  ): Promise<CardanoServiceAdapter> {
    if (customTransport) {
      return new CardanoServiceAdapter(createCardanoClient(customTransport, store), true);
    }

    if (config.cardanoMode === 'live') {
      if (!existsSync(config.cardanoBlueprintPath)) {
        throw new CardanoError(
          'CONFIGURATION',
          `Cardano blueprint not found at ${config.cardanoBlueprintPath}`
        );
      }
      const blueprint = JSON.parse(readFileSync(config.cardanoBlueprintPath, 'utf8')) as unknown;
      const client = await createPreprodClient(blueprint, store, process.env);
      return new CardanoServiceAdapter(client, false);
    }

    const client = createCardanoClient(createSyntheticTransport(), store);
    return new CardanoServiceAdapter(client, true);
  }

  async anchor(input: AnchorCommitmentInput): Promise<CardanoAnchorResult> {
    const receipt = await this.client.anchorCommitmentOnCardano(input);
    return { receipt, isDemo: this.isDemo };
  }

  async verifyReceipt(receipt: AnchoringReceipt): Promise<boolean> {
    return this.client.verifyAnchoringReceipt(receipt);
  }

  async checkHealth(): Promise<CardanoHealthStatus> {
    try {
      const ok = await this.client.checkCardanoHealth();
      return {
        status: ok ? 'ok' : 'unavailable',
        mode: this.isDemo ? 'mock' : 'live',
      };
    } catch {
      return {
        status: 'unavailable',
        mode: this.isDemo ? 'mock' : 'live',
      };
    }
  }
}

export { CardanoError };
