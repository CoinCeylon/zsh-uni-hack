# Backend integration — Cardano settlement

## 1. Package and ownership

Track 4 owns API authentication, Midnight proof verification, canonical IOC hashing, global deduplication/nullifier enforcement, database persistence, retries and workflow state. The Cardano package is server-only and must never be imported by the frontend.

Once Aiken and the SDK are built, from `backend/`:

```bash
npm install ../contracts-cardano/offchain
```

The backend must load root `.env` into its process as usual; the SDK does not read or print `.env` itself. Load the compiled `plutus.json` from a configured absolute path, not user input. The module exports ESM JavaScript and TypeScript declarations. Rebuild the SDK when developing it locally.

## 2. Interface

```typescript
import { createPreprodClient, CardanoError } from '@cybershield/cardano-settlement';
import type { AnchorStore, AnchorCommitmentInput, AnchoringReceipt } from '@cybershield/cardano-settlement';
import { readFile } from 'node:fs/promises';

// Implement this using your existing backend database (see section 4).
declare const store: AnchorStore;
const blueprint: unknown = JSON.parse(await readFile('/absolute/path/to/plutus.json', 'utf8'));
const cardano = await createPreprodClient(blueprint, store);

const input: AnchorCommitmentInput = {
  submissionId: 'sub-001',
  iocHash: 'a'.repeat(64), // example only; actual canonical SHA-256 from Track 4
  category: 'phishing',
  zkNullifier: 'b'.repeat(64), // actual verified Midnight nullifier
  timestamp: '2026-12-11T08:37:00Z', // original stable observation timestamp
};

// Only call after verified proof and completed AI correlation.
const receipt: AnchoringReceipt = await cardano.anchorCommitmentOnCardano(input);
```

The input object accepts exactly the five fields above. Unknown properties (including proof, raw IOC, contributor identity) are rejected. `iocHash` and `zkNullifier` must each be 64 hex characters; categories are the seven in `schemas/receipt.schema.json`. `timestamp` is RFC3339 with a timezone. Reuse the same submission ID and original timestamp for every retry; it is not the retry time.

### Public SDK methods

| Method | Result / semantics |
|---|---|
| `createPreprodClient(blueprint, store, env?)` | Configured server-side client; explicit Preprod and pinned relayer required; public Koios is the default (no API key needed). |
| `anchorCommitmentOnCardano(input)` | Returns `AnchoringReceipt` only after the transaction has been included in a block and original issuance, address and datum checks pass; otherwise throws a typed error. |
| `getTransactionStatus(submissionId)` | `pending` or `confirmed` plus block timestamp. Unknown ID throws. Releases its pending slot if confirmed; retry the anchor method to obtain the receipt. |
| `verifyAnchoringReceipt(receipt)` | Validates schema-compatible fields and checks historical chain evidence, even if the output has since been spent. Invalid schema or integrity failure throws; pending/time mismatch returns false. The off-chain IDs are not independently proven on-chain. |
| `checkCardanoHealth()` | Returns provider availability, or throws a typed provider error if the request fails. Does not guarantee balances or future execution. |

The backend maps the result to the existing receipt schema. Example shape (illustrative, not live chain evidence):

```json
{
  "receiptId": "<txHash>:<iocCommitment>",
  "submissionId": "sub-001",
  "iocCommitment": "<64 hex characters>",
  "category": "phishing",
  "timeWindow": "2026-12-11T08:00:00.000Z",
  "zkNullifier": "<64 hex characters>",
  "txHash": "<64 hex characters>",
  "explorerUrl": "https://preprod.cardanoscan.io/transaction/<txHash>",
  "anchoredAt": "2026-12-11T08:41:00.000Z"
}
```

`timeWindow` is the UTC hour of the observed IOC. `anchoredAt` is the chain's block timestamp, not the submission or client clock. A block inclusion is not a finality guarantee; deployments needing deeper confirmation must add their own confirmation-depth policy.

## 3. State transitions and error handling

The backend should keep the state at `CORRELATED` on retryable errors. Do not mark `ANCHORED` on transaction submission alone, do not publish a receipt before verification, and do not send the signed bytes to the frontend.

```typescript
try {
  const receipt = await cardano.anchorCommitmentOnCardano(input);
  // Persist receipt + transition to ANCHORED atomically in your database.
  // Then publish alerts; PUBLISHED is owned by Track 4.
} catch (error) {
  if (error instanceof CardanoError && error.retryable) {
    // Schedule bounded backoff for the SAME submissionId and original input.
    // Keep state CORRELATED; never synthesize a replacement transaction/hash.
  } else {
    // Fail closed, surface a sanitized reason and alert the operator.
    throw error;
  }
}
```

| Code | Meaning |
|---|---|
| `INVALID_INPUT`, `INVALID_DATUM`, `INVALID_RECEIPT` | Validation failure; correct the source, no blind retry. |
| `CONFIGURATION` | Missing/unsupported environment, blueprint, or relayer mismatch. |
| `CONFLICT` | The submission ID was reused with a different payload, or a storage invariant failed. |
| `PROVIDER`, `TRANSACTION` | Provider or build problem; inspect `retryable`. |
| `CONFIRMATION_TIMEOUT` | Anchor pending/ambiguous or another submission holds the relayer slot. Retry the pending submission first. |
| `INTEGRITY` | Unexpected on-chain evidence or malformed transaction; stop and investigate. |

Transactions are prepared and persisted before they are broadcast. A retry first checks for confirmation; if absent, it resubmits the identical signed CBOR and transaction hash. This avoids duplicate anchors even if the initial submission response is lost. It does **not** guarantee every transaction will eventually confirm. If inputs become invalid, or an anchor never confirms, an operator must reconcile against the chain before clearing the pending slot; do not blindly delete the record and re-create the transaction. Keep the dedicated wallet under exclusive SDK control. The SDK filters out UTxOs carrying this registry’s markers before coin selection; still keep spent marker tokens separate from the relayer funding wallet.

## 4. Mandatory durable backend storage

The package supplies `MemoryAnchorStore` for tests/demos, not production or process restarts. A production backend must provide `AnchorStore`:

```typescript
interface AnchorStore {
  exclusive<T>(operation: () => Promise<T>): Promise<T>;
  get(submissionId: string): Promise<AnchorRecord | undefined>;
  save(submissionId: string, record: AnchorRecord): Promise<void>;
  pendingSubmissionId(): Promise<string | undefined>;
  markConfirmed(submissionId: string): Promise<void>;
}
```

`AnchorRecord` contains a payload fingerprint, private salt, normalized commitment, and signed transaction hash + CBOR. Store the record in a restricted database table with encryption/access controls appropriate for the deployment. The commitment contains `submissionId`, salted commitment, category, hourly ISO timestamp and Unix seconds, nullifier. JSON serialization works for these fields (the datum conversion to bigint happens only during transaction construction).

Suggested columns: `submission_id` primary key, `fingerprint`, `salt`, `commitment_json`, `tx_hash`, `signed_cbor`, `status` (`pending`/`confirmed`). Use unique constraints on `submission_id`, `tx_hash`, and a database-backed lock per relayer. Enforce one pending anchor per relayer using a conditional unique constraint or locked queue. `save` must atomically insert the record and reserve the pending slot; **its durable commit must complete before returning**, even if subsequent submission/inspection fails. Do not wrap the whole network operation in a DB transaction that rolls back the record on a provider exception. `markConfirmed` should idempotently release the pending slot only for its owning ID; retain its historical record. `exclusive` must serialize all clients using the same relayer across workers (e.g. DB advisory lock or single dedicated queue worker). Use a safe lock implementation that releases on exceptions. Return fresh snapshots from `get` and do not mutate stored records.

Never expose `salt`, `signed_cbor`, `fingerprint`, raw IOC hash or wallet configuration through public receipt endpoints. The salt is necessary to reproduce/open the commitment privately if requested by an authorized auditor. Formula: SHA-256 of UTF-8 `CYBERSHIELD_IOC_COMMITMENT_V1` + NUL + 32 salt bytes + 32 canonical IOC hash bytes. No concatenation of hex characters. The random salt is generated once per stored submission. The Aiken datum has constructor 0 and fields `[commitment bytes, category UTF-8 bytes, Unix hour-start seconds, nullifier bytes]`.

## 5. Mock integration (no chain access)

The backend may use an injected fake transport in tests, as in `offchain/tests/anchor.test.ts`. The actual public `createCardanoClient(transport, store)` uses the same orchestration and validation logic as `createPreprodClient`. Never use this mock in the live application, and clearly label any mocked receipt as synthetic.

```typescript
import { createCardanoClient, MemoryAnchorStore } from '@cybershield/cardano-settlement';
import type { AnchorTransport } from '@cybershield/cardano-settlement';
let submitted = false;
const transport: AnchorTransport = {
  async build() { return { txHash: 'c'.repeat(64), cbor: '00' }; },
  async submit() { submitted = true; },
  async inspect() {
    return submitted
      ? { status: 'confirmed', anchoredAt: '2026-12-11T08:41:00Z' }
      : { status: 'pending' };
  },
  async health() { return true; },
};
const mockCardano = createCardanoClient(transport, new MemoryAnchorStore());
```

## 6. Live acceptance

After `aiken check`, `aiken build`, package installation and TypeScript build, configure the trusted relayer key hash and funded testnet credentials locally. Confirm provider health; send one synthetic IOC using the real backend pipeline and retry the same input until the receipt confirms. Open the receipt's Preprod explorer URL and inspect the output datum and minted marker. Verify two different submissions produce two independent UTxOs. Verify receipt validation against `schemas/receipt.schema.json` (use the backend's Ajv Draft 2020-12 validator), and check `verifyAnchoringReceipt` returns true. Do not issue a live test transaction with real incident data.

Privacy caveat: the public chain still exposes the relayer, coarse event bucket, actual inclusion time, nullifier, category and salted commitment; a public chain is not anonymity against all timing or external correlation. The scheme relies on a trusted relay verifying proofs off-chain. The minting policy is authentication evidence, not a tradeable or reputation asset. No new API endpoints or schema modifications are required.

### Standalone smoke test

The Cardano track includes `contracts-cardano/scripts/verify.sh --smoke`, which builds the blueprint and SDK, creates two synthetic independent anchors and verifies their receipts. It uses a private, durable single-host file store under `secrets/cardano-smoke/`, not the backend database. Use an exclusively controlled testnet relayer, do not run the backend relayer simultaneously, and never delete pending state to force a retry.
