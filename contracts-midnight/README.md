# Midnight Privacy Layer (`/contracts-midnight`)

**Owner:** Person 1  
**Status:** Implemented, tested live against `midnightntwrk/proof-server:9.0.2`, and deployed to **Midnight Preview**.

---

## 1. Architecture & Components

- **Compact ZK Contract ([`src/cybershield.compact`](src/cybershield.compact)):**
  - **Public Ledger State:** `admin`, `membersRoot` (depth-4 consortium Merkle root), `activeEpoch`, `usedNullifiers`.
  - **Private Witnesses:** `localAdminSecret`, `localMemberSecret`, `localMerkleSiblings`, `localMerkleDirections`.
  - **Circuits:**
    - `updateMembersRoot(newRoot)` — admin-gated membership root update (add/revoke organizations) + `activeEpoch` increment.
    - `submitThreatProof(canonicalIocHash, categoryCode)` — verifies depth-4 Merkle membership against `membersRoot` and computes domain-separated `zkNullifier = persistentHash(["CYBERSHIELD_SUBMISSION_V1", secret, canonicalIocHash])`.
- **TypeScript SDK ([`sdk/index.ts`](sdk/index.ts)):**
  - [`sdk/merkle.ts`](sdk/merkle.ts): `ConsortiumMerkleTree` (16-member depth-4 tree) using `@midnight-ntwrk/compact-runtime` `persistentHash` (1:1 match with Compact).
  - [`sdk/zkConfigProvider.ts`](sdk/zkConfigProvider.ts): `FileSystemZkConfigProvider` loading compiled `.bzkir`, `.prover`, and `.verifier` artifacts.
  - [`sdk/client.ts`](sdk/client.ts): `CyberShieldMidnightClient` generating real SNARK proofs via `http://localhost:6300`, validating Ledger-v9 `Proof.deserialize`, `transcriptDigest`, `membersRoot`, and `zkNullifier`, and formatting [`../schemas/submission.schema.json`](../schemas/submission.schema.json) records.
- **Midnight Preview Deployment ([`scripts/deploy.ts`](scripts/deploy.ts)):**
  - Deploys `cybershield.compact` to **Midnight Preview** using `WalletFacade` + `deployContract` and caches synced wallet state in `wallets/.midnight-preview-cache.json` (gitignored).

---

## 2. Prerequisites & Local Setup

1. **Compact Toolchain (`compactc 0.36.1` / `compact-runtime 0.21.0`):**
   ```bash
   compact update 0.36.1
   ```
2. **Midnight Proof Server (`9.0.2`):**
   ```bash
   docker pull midnightntwrk/proof-server:9.0.2
   docker run -d --name midnight-proof-server --network host midnightntwrk/proof-server:9.0.2
   curl -s http://localhost:6300/health
   ```
3. **Install Dependencies, Compile & Build:**
   ```bash
   npm install --prefix contracts-midnight
   npm run compile --prefix contracts-midnight
   npm run build --prefix contracts-midnight
   ```

---

## 3. Running Tests

```bash
# Run all 11 live Proof Server tests
npm test --prefix contracts-midnight

# Run with coverage report
npm run test:coverage --prefix contracts-midnight
```

Covers:
- P0: 3-organization proof generation & verification (Bank, Telco, Hospital)
- P0: Unregistered outsider rejection & forged SNARK rejection (`Proof.deserialize`)
- P0: Duplicate submission rejection via `zkNullifier`
- P0: Multi-organization corroboration on the same canonical IOC
- P1: Live member revocation (`membersRoot` update + `activeEpoch` increment)
- Schema compliance against [`../schemas/submission.schema.json`](../schemas/submission.schema.json)

---

## 4. Midnight Preview Deployment

1. Set `MIDNIGHT_NETWORK=preview`, `MIDNIGHT_PROOF_SERVER_URL=http://localhost:6300`, and your 24-word `MIDNIGHT_WALLET_SEED` in root `.env`.
2. Deploy:
   ```bash
   node --env-file=.env contracts-midnight/dist/scripts/deploy.js
   ```
3. **Live Preview Deployment:**
   - **Contract Address:** `f285d2916babb0cb75de17a1ec80064c3c1950d9b5ac81dbe423abbac0cb918f`
   - **Transaction Hash:** `43dafe45446b1bcadf4a69b50208bddd67ee186f4df3c9ec2f2e2ca85dbdae21`
   - **Block Height:** `495440`

---

## 5. Backend Integration Contract (Person 4)

Import from `contracts-midnight/dist/sdk/index.js`:

```ts
import {
  CyberShieldMidnightClient,
  hashCanonicalIoc,
} from '../contracts-midnight/dist/sdk/index.js';

const client = await CyberShieldMidnightClient.create({
  adminSecretHex: process.env.MIDNIGHT_ADMIN_SECRET!,
  initialMemberSecretsHex: [orgASecret, orgBSecret, orgCSecret],
  proofServerUrl: process.env.MIDNIGHT_PROOF_SERVER_URL ?? 'http://localhost:6300',
});

// Prover side
const iocHash = hashCanonicalIoc('example-phishing.com');
const proof = await client.generateThreatProof({
  memberSecretHex: orgASecret,
  canonicalIocHash: iocHash,
  categoryCode: 1,
});

// Verifier side (Backend)
const verification = await client.verifyThreatProof({
  ...proof,
  canonicalIocHash: iocHash,
  categoryCode: 1,
});
const record = client.toSubmissionRecord({ iocHash, proofResult: proof, verification });
```
