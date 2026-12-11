# Midnight Privacy Layer (`/contracts-midnight`)

**Owner:** Person 1

## Implemented Components
- **Compact ZK Contract:** [`src/cybershield.compact`](src/cybershield.compact)
  - Public ledger state: `admin`, `membersRoot`, `activeEpoch`, `usedNullifiers`.
  - Circuits: `updateMembersRoot(newRoot)` (admin-gated) and `submitThreatProof(canonicalIocHash, categoryCode)` (verifies depth-4 Merkle membership + computes domain-separated `zkNullifier`).
- **TypeScript SDK:** [`sdk/`](sdk/index.ts)
  - `ConsortiumMerkleTree` (`addMember`, `revokeMember`, `getMerkleProof`) using `@midnight-ntwrk/compact-runtime` `persistentHash` (1:1 match with Compact).
  - `CyberShieldMidnightClient` (`create`, `addMember`, `revokeMember`, `generateThreatProof`, `verifyThreatProof`, `toSubmissionRecord`).
- **Tests:** [`tests/cybershield.test.ts`](tests/cybershield.test.ts) — validates 3-org P0 flow, outsider rejection, duplicate nullifier rejection, multi-org corroboration, P1 member revocation, unauthorized admin rejection, and [`../schemas/submission.schema.json`](../schemas/submission.schema.json) compliance.

## Commands
```bash
# 1. Compile Compact contract (generates managed/cybershield/)
npm run compile

# 2. TypeScript build
npm run build

# 3. Run unit & integration tests with coverage
npm run test:coverage
```

## Integration Contract for Person 4 (Backend)
Import from `@cybershield/midnight` (or `../contracts-midnight/dist/sdk/index.js`):
```ts
import {
  CyberShieldMidnightClient,
  hashCanonicalIoc,
} from '../contracts-midnight/dist/sdk/index.js';
```
- `generateThreatProof({ memberSecretHex, canonicalIocHash, categoryCode })` → `{ zkProof, zkNullifier, merkleRoot }`
- `verifyThreatProof({ zkProof, zkNullifier, merkleRoot, canonicalIocHash, categoryCode })` → `{ verified, reason? }`
- `toSubmissionRecord({ submissionId, iocHash, proofResult, verification })` → [`submission.schema.json`](../schemas/submission.schema.json)
