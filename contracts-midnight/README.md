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

1. **Compact Toolchain (`compactc 0.37.0` / `compact-runtime 0.22.0`):**
   ```bash
   compact update 0.37.0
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

## 4. Live Preview workflow

The Companion keeps its Docker proof server on the analyst workstation. It proves a
`submitReport` contract call locally. CyberShield sponsors the call with its Preview
wallet and waits for the deployed contract to record the report binding before
continuing to AI correlation and Cardano settlement. The report contents and the
binding salt stay off-chain. The Cardano receipt remains independent of Preview.

Deploy a fresh contract with the revised schema. Use a funded Preview wallet with
DUST, a privately generated 32-byte `MIDNIGHT_ADMIN_SECRET`, and a private
`MIDNIGHT_PRIVATE_STATE_PASSWORD`. The deployment starts with empty membership.

```bash
npm run compile --prefix contracts-midnight
npm run build --prefix contracts-midnight
node --env-file=.env contracts-midnight/dist/scripts/deploy.js
```

Set `MIDNIGHT_NETWORK=preview`, `MIDNIGHT_MODE=live`, and the returned
`MIDNIGHT_CONTRACT_ADDRESS` in the backend environment. Use a fresh database for a
fresh contract. Keep the backend proof server available for membership updates and
sponsor wallet operations. Run one sponsor backend per wallet and contract. Rebuild
and distribute Companion against the revised artifacts before enrolling an analyst.

For the live acceptance test, run the proof server, then run this command from
`backend/`. Use a dedicated test deployment and test database. By default the test
uses Cardano's synthetic adapter. To settle the report on Preprod too, set
`TEST_PREVIEW_CARDANO=1` with the existing Preprod wallet configuration. To include
the real AI engine, start it on port 24800 and set `TEST_PREVIEW_AI=1`.

```bash
TEST_LIVE_MIDNIGHT=1 node --env-file=../.env --import tsx --test tests/midnight-onboarding.test.ts
```

The local SDK compatibility tests exercise the old proof envelope. Their structural
checks do not establish SNARK validity and are outside live report acceptance.
