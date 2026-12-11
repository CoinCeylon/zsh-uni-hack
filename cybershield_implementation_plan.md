# CyberShield Exchange — Implementation Plan (Revised Architecture)

## 1. Overview
**CyberShield Exchange** is a privacy-preserving collaborative cyber-defence platform where consortium organizations (banks, telcos, hospitals, enterprises) share threat intelligence indicators (IOCs) without exposing their identity, internal infrastructure, or breach details.

- **Midnight (Compact):** Zero-knowledge membership verification against an updatable/revocable consortium Merkle root, plus domain-separated member-scoped nullifiers (`hash(domainTag, memberSecret, canonicalIocHash)`) to prevent per-member spam.
- **Backend Verifier & Relayer (Explicit Cross-Chain Trust Boundary):** The Backend cryptographically verifies Midnight ZK proofs, performs global IOC canonicalization/deduplication, and acts as the **authenticated consortium relayer** to Cardano. Cardano authenticates the relayer and provides independently inspectable, tamper-evident commitment evidence (Cardano does **not** natively verify Midnight ZK proofs on-chain).
- **Cardano (Aiken):** Minimal, privacy-safe on-chain commitments (`ioc_commitment`, `category`, `time_window`, `zk_nullifier`) anchored as independent UTxOs (no single contested registry UTxO, no contributor `submitter_pkh` on-chain, and no reputation/staking in V1).
- **AI / Evidence-First Correlation Engine (Python + NetworkX + Experimental GNN):** Normalizes indicators, builds explainable infrastructure/threat graphs (ASN, IP, domain similarity, certificates, URLhaus/PhishTank feeds), assigns transparent campaign confidence scores (`unverified` → `corroborated` → `validated`), and runs an experimental GNN model alongside deterministic evidence.

---

## 2. System Architecture & Corrected Orchestration Order

```text
1. [Organization / SOC]
      │  Submits indicator + Midnight ZK membership proof
      ▼
2. [Backend: Receive & Canonicalize]
      │  Validates payload (ioc.schema.json) & canonicalizes IOC (e.g. strip scheme/trailing slash)
      ▼
3. [Backend: Existing Intelligence & Global Deduplication]
      │  Checks if canonical IOC already exists across consortium (updates corroborationCount)
      ▼
4. [Backend + Midnight: Privacy Verification] (submission.schema.json)
      │  Verifies ZK proof against active membersRoot & rejects duplicate member zkNullifier
      │  State: RECEIVED → VALIDATED → PRIVACY_VERIFIED
      ▼
5. [AI Correlation & Confidence Assessment] (campaign.schema.json)
      │  Links related IOCs with explainable evidence (ASN/IP/domain/feed) + experimental GNN
      │  State: CORRELATED
      ▼
6. [Cardano Aiken Relayer Anchoring] (receipt.schema.json)
      │  Consortium relayer anchors salted ioc_commitment + time_window + zk_nullifier (independent UTxO)
      │  State: ANCHORED
      ▼
7. [Early-Warning Broadcast] (warning.schema.json)
         Publishes campaign updates & actionable alerts via REST + WebSocket
         State: PUBLISHED
```

---

## 3. Core Components, Trust Boundaries & Schemas

| Layer | Technology | Responsibility & Trust Boundary |
|---|---|---|
| **Privacy / ZK** | Midnight (Compact + Proof Server) | Updatable `membersRoot` (add/revoke members), anonymous membership proof, domain-separated `zkNullifier` |
| **Settlement / Audit** | Cardano (Aiken + Lucid/Mesh) | Independent UTxO per commitment on Preprod; authenticates consortium relayer; stores zero contributor identity |
| **AI / Graph Engine** | Python, FastAPI, NetworkX + PyTorch Geometric | Canonicalization, URLhaus/PhishTank correlation, explainable `evidence[]`, `confidenceState`, experimental GNN |
| **Backend API** | Node.js / TypeScript + WebSocket | Owns integration contract, verifies Midnight proofs, manages explicit workflow states & retries |
| **Frontend** | Next.js / React + TailwindCSS + Force-Graph/D3 | Multi-org submission demo, explainable campaign graph, alert feed, proof & Cardanoscan verification |
| **Shared Schemas** | JSON Schema Draft 2020-12 (`/schemas`) | Separated by stage: `ioc`, `submission`, `receipt`, `campaign`, `warning` |

---

## 4. Prioritized Scope (48-Hour Delivery)

| Priority | Component | Required Outcome |
|---|---|---|
| **P0** | **Midnight** | Real membership proof against active `membersRoot` and invalid-member rejection |
| **P0** | **Cardano** | Real Preprod transaction anchoring minimal commitment (`ioc_commitment`, `time_window`, `zk_nullifier`) via relayer |
| **P0** | **Backend** | Complete state-managed workflow (`RECEIVED` → `PUBLISHED`), proof verification, global deduplication/corroboration, retries |
| **P0** | ~~**AI Engine**~~ | ~~Real indicator canonicalization + explainable graph correlation (`evidence[]` + `confidenceState`)~~ **[DONE]** |
| **P0** | **Frontend** | 3-organization submission flow, explainable campaign graph, alerts, proof & Cardanoscan links |
| **P1** | **Midnight** | Live member revocation (`membersRoot` update rejecting old credentials) & member-scoped nullifier test |
| **P1** | ~~**AI**~~ | ~~Experimental GNN clustering/scoring shown alongside deterministic baseline evidence~~ **[DONE]** (`models/graphsage_weights.npz`) |
| **P2** | *(Deferred)* | Anonymous reputation/staking & large-scale batch Merkle rollups (excluded from V1 hackathon scope) |

---

## 5. Parallel Execution Plan (5 People + AI Agents)

### Day 1: Core Build & Integration Contracts (Hours 0–24)

#### Hours 0–2: Kickoff, Schemas & Environment Setup
- ~~Lock stage-separated JSON schemas in `/schemas`:~~ **[DONE]**
  - ~~`schemas/ioc.schema.json` (canonical IOC + `confidenceState`: `unverified` | `corroborated` | `validated`)~~ **[DONE]**
  - ~~`schemas/submission.schema.json` (`zkProof`, `zkNullifier`, `merkleRoot`, workflow `status`)~~ **[DONE]**
  - ~~`schemas/receipt.schema.json` (minimal Cardano commitment receipt: `iocCommitment`, `timeWindow`, `zkNullifier`, `txHash`)~~ **[DONE]**
  - ~~`schemas/campaign.schema.json` (explainable `evidence[]`, graph topology, optional `gnnExperimentalScore`)~~ **[DONE]**
  - ~~`schemas/warning.schema.json` (actionable alerts, `recommendedMitigations`, `cardanoTxHashes`, `zkVerified`)~~ **[DONE]**
  - ~~`schemas/README.md`~~ **[DONE]**
- ~~Initialize monorepo structure (`contracts-midnight/`, `contracts-cardano/`, `ai-engine/`, `backend/`, `frontend/`, `schemas/`, `scripts/`, `wallets/`) with track `README.md` files and root `README.md`~~ **[DONE]**
- ~~Create environment checklist & toolchain scripts (`REQUIREMENTS.md`, `scripts/setup_and_check.sh`, `scripts/install_toolchains.sh`, `.env.example`, `.env`)~~ **[DONE]**
- ~~Install core tools (`Git`, `Node.js`, `npm`, `Python 3`, `Docker`, `Aiken v1.1.24`, Midnight Proof Server image)~~ **[DONE]**
- **Remaining Kickoff Tasks (Tagged by Owner):**
  - [ ] **[Person 1]** Run `./scripts/install_toolchains.sh` (or `compact update`) to verify `compact` CLI + `compactc`, and start Midnight Proof Server (`docker run -p 6300:6300 midnightnetwork/proof-server:latest`). See [`contracts-midnight/README.md`](contracts-midnight/README.md).
  - [ ] **[Person 1 & Person 4]** Provision & fund **Midnight Testnet** wallet seed (`tDUST` faucet) and set `MIDNIGHT_WALLET_SEED` in `.env`. See [`wallets/README.md`](wallets/README.md).
  - [x] **[Person 2 & Person 4]** Provision & fund **Cardano Preprod** wallet (`tADA` faucet) and configure the public Koios provider, with `CARDANO_WALLET_MNEMONIC` and `CARDANO_RELAYER_KEY_HASH` in `.env`. See [`contracts-cardano/README.md`](contracts-cardano/README.md) and [`wallets/README.md`](wallets/README.md).

---

#### Hours 2–12: Parallel Core Build + Mock Interface Lock

> **Integration Rule:** Person 4 defines the exact REST/SDK interfaces immediately in Hour 2 with temporary mock adapters so Frontend and Backend integrate on Day 1 without waiting for chains/AI to finish, then swaps each adapter to the live service as it lands.

##### Track 1 — Midnight Privacy Layer (`contracts-midnight/`) [Person 1]
1. **Compact Contract (`contracts-midnight/src/cybershield.compact`):**
   - Public ledger state: updatable `membersRoot` (admin-controlled add/revoke), `usedNullifiers`, `activeEpoch`.
   - Private witness: `memberSecret`, Merkle inclusion path against `membersRoot`.
   - Circuit `submitThreatProof(canonicalIocHash, categoryCode)`:
     - Verifies Merkle membership against current `membersRoot` (revoked members fail immediately).
     - Computes domain-separated `zkNullifier = hash("CYBERSHIELD_SUBMISSION_V1", memberSecret, canonicalIocHash)` and rejects if already in `usedNullifiers`.
2. **SDK & Tests (`contracts-midnight/sdk/`):**
   - Helper functions: `addMember`, `revokeMember`, `generateThreatProof`, `verifyThreatProof`.
   - Tests: 3 valid consortium members succeed; invalid member fails; revoked member fails using old state; duplicate submission by same member fails.

##### Track 2 — Cardano Settlement Layer (`contracts-cardano/`) [Person 2]

**Implementation and standalone Preprod acceptance complete (2026-12-11).** 27 Aiken and 25 SDK tests passed; two independent synthetic commitments were confirmed and verified through Koios. See the [Cardano validation evidence](contracts-cardano/README.md#validation-status). Backend integration remains Track 4 work.
1. **Aiken Smart Contract (`contracts-cardano/validators/ioc_registry.ak`):**
   - **Minimal Datum (`CommitmentDatum`):** `ioc_commitment: ByteArray` (salted 32-byte commitment), `category: ByteArray`, `time_window: Int`, `zk_nullifier: ByteArray`. *(No `submitter_pkh`, no `reputation_score`, no raw IOC or proof payload.)*
   - **Independent UTxO Design:** Each anchored submission creates an independent script UTxO (no shared single-UTxO bottleneck).
   - **Validator Rules:**
     - `ioc_commitment` and `zk_nullifier` must each be 32 bytes.
     - `time_window > 0`.
     - Hourly UTC Unix seconds and a category from the shared schema are required.
     - Spending must be signed by the authorized consortium relayer verification key hash (parameterized in validator).
   - **Creation Authentication (`validators/commitment_policy.ak`):** A separate parameterized minting policy requires the relayer signature, exactly one commitment-named marker at the registry address, and a matching inline datum. A spending validator alone cannot authenticate UTxO creation. Original issuance, not a later transfer of a marker, is the evidence for an authentic receipt.
2. **Tests & Preprod Builder (`contracts-cardano/offchain/`):**
   - `aiken check` tests positive and negative validation, minting and spending rules.
   - `aiken build` → `plutus.json` + Lucid Evolution TypeScript package `anchorCommitmentOnCardano(payload) -> receipt.schema.json`.
   - Backend-owned durable anchor store keeps the signed transaction before submission and serializes relayer operations; retry the same submission and signed bytes. See [`contracts-cardano/BACKEND_INTEGRATION.md`](contracts-cardano/BACKEND_INTEGRATION.md).

##### Track 3 — AI & Evidence-First Correlation Engine (`ai-engine/`) [Person 3] **[DONE]**
1. ~~**Canonicalizer & Public Feed Baseline (`ai-engine/app/normalizer.py`):**~~ **[DONE]**
   - ~~Strict IOC canonicalization (`http://Example.com/` → `example.com` before hashing/matching) so nullifiers and global deduplication align.~~ **[DONE]**
   - ~~Baseline ingestion from OpenPhish (`300` URLs), Phishing.Database (`393,248` domains), Feodo Tracker (`5` C2 IPs), Tranco Top-1M (`1,000,000` benign domains), plus URLhaus/PhishTank parsers.~~ **[DONE]**
2. ~~**Evidence-First Graph Correlator (`ai-engine/app/correlator.py`):**~~ **[DONE]**
   - ~~Links indicators using deterministic, inspectable features: shared IP/ASN, domain lexical similarity, shared TLS cert metadata, MITRE TTP overlap, and external feed matches.~~ **[DONE]**
   - ~~Outputs `campaign.schema.json` with explicit `evidence[]` entries explaining **why** IOCs were connected + transparent `confidenceScore` and `warning.schema.json` alerts.~~ **[DONE]**
3. ~~**Trained Experimental GraphSAGE (`ai-engine/app/gnn_model.py` & `ai-engine/app/train_gnn.py`):**~~ **[DONE]**
   - ~~Trained via PyTorch (`400` epochs) on `11,055` samples (`8,844` train / `2,211` held-out validation): `val_loss: 0.0002`, `accuracy: 1.0`, `f1: 1.0`.~~ **[DONE]**
   - ~~Saved portable weights to `ai-engine/models/graphsage_weights.npz` (works with PyTorch Geometric or NumPy fallback).~~ **[DONE]**
4. ~~**FastAPI Service (`ai-engine/app/main.py` on port `8000`):**~~ **[DONE]**
   - ~~`POST /correlate` → updates graph, returns `{ ioc, campaign, warning, confidenceState }`.~~ **[DONE]**
   - ~~`GET /campaigns`, `GET /warnings`, `GET /health` (`gnnWeightsLoaded: true`; 26 pytest tests passing, 86% coverage).~~ **[DONE]**

##### Track 4 — Backend & Orchestrator (`backend/`) [Person 4]
1. **Persistence & State Machine (`backend/src/db/`):**
   - SQLite/PostgreSQL tables for `iocs`, `submissions`, `receipts`, `campaigns`, `warnings`, `nullifiers`.
   - Explicit workflow states: `RECEIVED → VALIDATED → PRIVACY_VERIFIED → CORRELATED → ANCHORED → PUBLISHED` (or `REJECTED`), with retry queue if Cardano or AI fails downstream.
2. **Orchestration Pipeline (`backend/src/services/orchestrator.ts`):**
   - Validate & canonicalize IOC (`ioc.schema.json` via `ajv`).
   - Check global deduplication / corroboration (`corroborationCount` increment when a second independent org reports the same canonical IOC).
   - Verify Midnight ZK proof & nullifier (`submission.schema.json`).
   - Call AI Engine `/correlate` (`campaign.schema.json`).
   - Anchor salted commitment via Cardano relayer (`receipt.schema.json`).
   - Publish `warning.schema.json` via REST + WebSocket (`/ws/alerts`).
3. **Endpoints:** `POST /api/threats/submit`, `GET /api/threats/feed`, `GET /api/campaigns/:id`, `GET /api/warnings`, `GET /api/health`.

##### Track 5 — Frontend SOC Dashboard (`frontend/`) [Person 5]
1. **Organization Simulation & Submission View:**
   - Switch between simulated consortium org views (Org A: Bank, Org B: Telco, Org C: Hospital) to submit sanitized IOCs and inspect what stays private (Midnight proof) vs what goes on-chain (Cardano commitment).
2. **Explainable Campaign Graph & Verification Panel:**
   - Force-directed graph (`graph.nodes`, `graph.edges`) showing connected IOCs and **human-readable evidence cards** explaining why indicators were linked.
   - Displays Midnight `zkVerified` status, `confidenceState` badge (`unverified` / `corroborated` / `validated`), and clickable `https://preprod.cardanoscan.io/transaction/<txHash>` links.
3. **Early-Warning Feed:**
   - Real-time WebSocket alert stream filtered by `targetSector` and `severity`.

---

#### Hours 12–24: Live Service Integration
- [ ] Replace Backend mock Midnight adapter with live Midnight SDK + Proof Server (`localhost:6300`).
- [ ] Replace Backend mock Cardano adapter with live Lucid/Mesh relayer submitting real Preprod transactions (`plutus.json` + Koios).
- [ ] Connect Backend → live AI/GNN FastAPI (`localhost:8000/correlate`) and verify schema compliance across all 5 JSON schemas.

---

### Day 2: End-to-End Verification & Hardening (Hours 24–48)

#### Hours 24–34: Frontend Wiring & Error Handling
- [ ] Wire Frontend Submission UI, Campaign Graph, and Alert Feed to live Backend REST + `/ws/alerts`.
- [ ] Display explicit workflow status transitions (`PRIVACY_VERIFIED` → `CORRELATED` → `ANCHORED` → `PUBLISHED`) and retry indicators if Cardano confirmation is pending.

#### Hours 34–42: Core Product Acceptance Test (3-Org Scenario + Negative Tests)
- [ ] **Positive Flow (3 Organisations — Coordinated Phishing Campaign):**
  1. **Org A (Bank)** submits phishing domain `example-phishing[.]com` → Midnight verifies membership without revealing Org A → AI creates campaign → Cardano Preprod anchors commitment (`txHash` verifiable on Cardanoscan).
  2. **Org B (Telco)** submits related domain `malicious-login[.]net` → Backend/Midnight verifies distinct member → AI correlates both IOCs into one campaign with concrete `evidence[]` (shared IP/ASN, domain similarity) and upgrades `confidenceState`.
  3. **Org C (Hospital / Peer Bank)** receives real-time early-warning alert with `recommendedMitigations`, `zkVerified: true`, and Cardanoscan proof links—without seeing Org A or Org B's identity.
- [ ] **Negative Tests:**
  - Unregistered / invalid member proof → **rejected**.
  - Revoked member proof against old root → **rejected** *(P1)*.
  - Same member resubmitting same canonical IOC (`http://example.com` vs `example.com/`) → **rejected** by nullifier check.
  - Malformed IOC payload → **rejected** at schema validation.
- [ ] Run automated checks across all tracks (`aiken check`, Midnight circuit tests, `pytest`, Backend tests, Frontend build).

#### Hours 42–48: Deployment & Final Walkthrough
- [ ] Launch unified stack (`docker-compose.yml` or hosted deployment) with live Midnight Proof Server, Cardano Preprod relayer, AI Engine, Backend, and Frontend.
- [ ] Finalize root `README.md`, architecture diagram, and live end-to-end demo script.
