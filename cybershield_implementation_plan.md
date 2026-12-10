# CyberShield Exchange — Implementation Plan

## 1. Overview
**CyberShield Exchange** is a privacy-preserving collaborative cyber-defence platform where organizations (banks, telcos, hospitals, enterprises) share threat intelligence indicators (IOCs) without exposing their identity, internal infrastructure, or breach details.

- **Midnight (Compact):** Zero-knowledge membership & selective disclosure proofs (prove a threat report comes from an authorized organization without revealing which one, plus deterministic nullifiers to prevent spam).
- **Cardano (Aiken):** Tamper-evident registry of threat indicator hashes, timestamps, nullifier receipts, contributor reputation/staking, and verified alert distribution.
- **AI / Correlation Engine (Python + PyTorch Geometric / NetworkX):** Correlates submitted indicators across organizations using Graph Neural Networks (GNNs) to detect coordinated campaigns and predict likely next targets.

---

## 2. System Architecture

```text
[Organization / SOC]
   │  1. Submits sanitized IOC (ioc.schema.json)
   ▼
[Midnight Compact Contract] (/contracts-midnight)
   │  2. Generates ZK proof + nullifier: "Valid consortium member, non-duplicate"
   ▼
[Cardano Aiken Contract] (/contracts-cardano)
   │  3. Anchors iocHash, category, timestamp, zkNullifier, & updates reputation
   ▼
[AI Correlation & GNN Engine] (/ai-engine)
   │  4. Links related IOCs into attack campaigns (campaign.schema.json) & scores risk
   ▼
[Backend & Early-Warning Dashboard] (/backend, /frontend)
      5. Broadcasts actionable alerts (warning.schema.json) via REST + WebSocket
```

---

## 3. Core Components & Tech Stack

| Layer | Technology | Responsibility |
|---|---|---|
| **Privacy / ZK** | Midnight (Compact + Proof Server) | Anonymous member verification, deterministic nullifier, selective disclosure |
| **Settlement / Audit** | Cardano (Aiken + Lucid/Mesh) | Immutable IOC registry, timestamps, reputation/staking logic on Preprod |
| **AI / Graph Engine** | Python, FastAPI, NetworkX / PyTorch Geometric | IOC normalization, threat graph construction, GNN campaign clustering & sector risk |
| **Backend API** | Node.js / TypeScript (Express/Fastify + WebSocket) | Orchestrates Midnight proofs, Cardano tx submission, DB persistence, & alert feeds |
| **Frontend** | Next.js / React + TailwindCSS + Force-Graph/D3 | SOC dashboard, threat submission, interactive campaign graph, live alert feed |
| **Shared Contracts** | JSON Schema Draft 2020-12 (`/schemas`) | Single source of truth (`ioc.schema.json`, `campaign.schema.json`, `warning.schema.json`) |

---

## 4. 48-Hour Parallel Execution Plan (5 People + AI Agents — Full Production Build, No Simulations)

To deliver the **complete, live end-to-end system** in 2 days without cutting any features, work is split into **5 parallel tracks** executed simultaneously with AI coding agents handling boilerplate, test generation, and integration scaffolding.

### Team & Track Ownership

| Member | Track | Directory | Core Deliverables (Real & Live) |
|---|---|---|---|
| **Person 1** | **Midnight Privacy Layer** | `contracts-midnight/` | Live Compact smart contract on Midnight testnet, ZK membership Merkle tree, real proof generation & verification SDK |
| **Person 2** | **Cardano Settlement Layer** | `contracts-cardano/` | Live Aiken validator on Cardano Preprod testnet, Lucid/Mesh tx builder, real on-chain IOC anchoring & reputation state |
| **Person 3** | **AI & GNN Engine** | `ai-engine/` | Real PyTorch Geometric / NetworkX GNN pipeline trained on public threat feeds (URLhaus / PhishTank), live FastAPI inference |
| **Person 4** | **Backend & Orchestrator** | `backend/` | Real REST + WebSocket API, SQLite/PostgreSQL persistence, schema validation, live Midnight + Cardano + AI orchestration |
| **Person 5** | **Frontend SOC Dashboard** | `frontend/` | Full Next.js + TailwindCSS SOC UI, live threat submission, interactive threat graph, real-time WebSocket alert feed |

---

### Day 1: Core Build & Live Testnet Deployment (Hours 0–24)

#### Hours 0–2: Kickoff, Schemas & Environment Setup
- ~~Lock shared JSON schemas in `/schemas`:~~ **[DONE]**
  - ~~`schemas/ioc.schema.json` (`iocHash`, `iocType`, `sanitizedValue`, `category`, `targetSector`, `mitreTechniques`, `timestamp`, `zkProof`, `zkNullifier`, `txHash`, `campaignId`, `riskScore`)~~ **[DONE]**
  - ~~`schemas/campaign.schema.json` (campaign metadata, `predictedNextSectors`, `graph.nodes`, `graph.edges`)~~ **[DONE]**
  - ~~`schemas/warning.schema.json` (early-warning alerts, `recommendedMitigations`, `cardanoTxHashes`, `zkVerified`)~~ **[DONE]**
  - ~~`schemas/README.md` (field lifecycle & validation documentation)~~ **[DONE]**
- ~~Initialize monorepo structure (`contracts-midnight/`, `contracts-cardano/`, `ai-engine/`, `backend/`, `frontend/`, `schemas/`, `scripts/`, `wallets/`) with track `README.md` files and root `README.md`~~ **[DONE]**
- ~~Create environment checklist & toolchain scripts (`REQUIREMENTS.md`, `scripts/setup_and_check.sh`, `scripts/install_toolchains.sh`, `.env.example`, `.env`)~~ **[DONE]**
- ~~Install core tools (`Git`, `Node.js`, `npm`, `Python 3`, `Docker`, `Aiken v1.1.24`, Midnight Proof Server image)~~ **[DONE]**
- **Remaining Kickoff Tasks (Tagged by Owner):**
  - [ ] **[Person 1]** Run `./scripts/install_toolchains.sh` (or `compact update`) to verify `compact` CLI + `compactc`, and start Midnight Proof Server (`docker run -p 6300:6300 midnightnetwork/proof-server:latest`). See [`contracts-midnight/README.md`](contracts-midnight/README.md).
  - [ ] **[Person 1 & Person 4]** Provision & fund **Midnight Testnet** wallet seed (`tDUST` faucet) and set `MIDNIGHT_WALLET_SEED` in `.env`. See [`wallets/README.md`](wallets/README.md).
  - [ ] **[Person 2 & Person 4]** Provision & fund **Cardano Preprod** wallet (`tADA` faucet) + **Blockfrost Preprod** API key, and set `CARDANO_WALLET_MNEMONIC` and `BLOCKFROST_PROJECT_ID` in `.env`. See [`contracts-cardano/README.md`](contracts-cardano/README.md) and [`wallets/README.md`](wallets/README.md).

---

#### Hours 2–12: Parallel Core Build (AI-Accelerated)

##### Track 1 — Midnight Privacy Layer (`contracts-midnight/`) [Person 1]
1. **Compact Contract (`contracts-midnight/src/cybershield.compact`):**
   - Private state / witness: `memberSecret`, Merkle inclusion path against consortium `membersRoot`.
   - Public ledger state: `membersRoot`, `usedNullifiers` set, `verifiedSubmissionsCount`.
   - Circuit `submitThreatProof(iocHash, categoryCode, timestamp)`:
     - Verifies Merkle membership proof (`memberSecret` ∈ `membersRoot`) without revealing organization identity.
     - Computes deterministic `zkNullifier = hash(memberSecret, iocHash)` and asserts `zkNullifier ∉ usedNullifiers` to prevent duplicate/spam submissions.
     - Inserts `zkNullifier` into `usedNullifiers` and outputs serialized `zkProof` + `zkNullifier`.
2. **Compilation & Testnet Deployment:**
   - Compile with `compact compile`, generate ZK keys, run local `midnightnetwork/proof-server:latest` on port `6300`, and deploy to Midnight testnet.
3. **Node/TS SDK Wrapper (`contracts-midnight/sdk/`):**
   - Export `generateThreatProof({ memberSecret, iocHash, category, timestamp }) -> { zkProof, zkNullifier }` and `verifyThreatProof({ zkProof, zkNullifier, iocHash }) -> boolean` for Backend consumption.

##### Track 2 — Cardano Settlement Layer (`contracts-cardano/`) [Person 2]
1. **Aiken Smart Contract (`contracts-cardano/validators/ioc_registry.ak`):**
   - **Datum (`IocDatum`):** `ioc_hash: ByteArray`, `category: ByteArray`, `timestamp: Int`, `zk_nullifier: ByteArray`, `submitter_pkh: VerificationKeyHash`, `reputation_score: Int`.
   - **Redeemer (`RegistryAction`):** `AnchorIoc` | `UpdateReputation { delta: Int }`.
   - **Validator Rules:**
     - `ioc_hash` must be 32 bytes (SHA-256) and `zk_nullifier` must be 32 bytes.
     - Enforce strictly positive `timestamp` and valid signature from authorized relayer/consortium key.
     - Prevent tampering of anchored `ioc_hash` once locked at the script UTxO.
2. **Aiken Unit Tests (`aiken check`):**
   - Test valid IOC anchoring, invalid hash length rejection, unauthorized reputation update rejection, and datum continuity.
3. **Preprod Deployment & Off-Chain Tx Builder (`contracts-cardano/offchain/`):**
   - Run `aiken build` → generate `plutus.json`.
   - Build Lucid/Mesh TypeScript helper `anchorIocOnCardano(iocPayload) -> { txHash, explorerUrl }` targeting Cardano Preprod via `BLOCKFROST_PROJECT_ID`.

##### Track 3 — AI & GNN Correlation Engine (`ai-engine/`) [Person 3]
1. **Threat Feed Ingestion & Graph Builder (`ai-engine/app/graph_builder.py`):**
   - Ingest real baseline threat data from public feeds (e.g., Abuse.ch URLhaus / PhishTank) + live submitted IOCs.
   - Normalize observables (`sanitizedValue`, `iocType`, TLD/domain tokens, IP/ASN features, `mitreTechniques`, `targetSector`).
   - Construct heterogeneous NetworkX/PyTorch Geometric graph (`ioc`, `campaign`, `sector`, `infrastructure` nodes; `belongs_to`, `shares_asn`, `similar_domain`, `co_occurring`, `targets_sector` edges).
2. **GNN Model (`ai-engine/app/gnn_model.py`):**
   - Implement GraphSAGE / GAT model in PyTorch Geometric to:
     - Compute node embeddings and cluster incoming IOCs into existing or new `campaignId`s with `confidenceScore`.
     - Compute `riskScore` (0–100) and `predictedNextSectors` probabilities via link-prediction/sector classification.
3. **FastAPI Service (`ai-engine/app/main.py` on port `8000`):**
   - `POST /correlate`: Accepts IOC (`ioc.schema.json`), updates threat graph, returns `{ iocHash, campaignId, riskScore, campaign, warning? }` strictly matching `campaign.schema.json` and `warning.schema.json`.
   - `GET /campaigns`: Returns all active campaigns with `graph.nodes` and `graph.edges`.
   - `GET /warnings`: Returns generated early-warning alerts.

##### Track 4 — Backend & Orchestrator (`backend/`) [Person 4]
1. **Database & Schema Validation (`backend/src/db/`, `backend/src/validation/`):**
   - Initialize SQLite/PostgreSQL tables: `iocs`, `campaigns`, `warnings`, `nullifiers`.
   - Validate all incoming and outgoing payloads against `/schemas/*.schema.json` using `ajv`.
2. **Orchestration Pipeline (`backend/src/services/orchestrator.ts`):**
   - On `POST /api/threats/submit`:
     1. Validate request against `ioc.schema.json` (generate SHA-256 `iocHash` if raw sanitized value provided).
     2. Call Midnight SDK → obtain real `zkProof` + `zkNullifier` (reject if nullifier already used).
     3. Call Cardano Lucid/Mesh helper → submit Preprod tx → obtain real `txHash`.
     4. Call AI Engine `POST /correlate` → obtain `campaignId`, `riskScore`, updated `campaign`, and optional `warning`.
     5. Persist all records and broadcast new IOC / campaign / warning over WebSocket (`/ws/alerts`).
3. **REST Endpoints (`backend/src/routes/`):**
   - `POST /api/threats/submit`
   - `GET /api/threats/feed` (returns anchored IOCs + correlated campaigns)
   - `GET /api/campaigns/:id` (returns campaign details + graph topology)
   - `GET /api/warnings` (filterable by `targetSector` and `severity`)
   - `GET /api/health` (checks DB, Midnight proof server, Cardano Blockfrost, and AI Engine connectivity)

##### Track 5 — Frontend SOC Dashboard (`frontend/`) [Person 5]
1. **App Shell & Real-Time State (`frontend/src/app/`):**
   - Next.js App Router + TailwindCSS dark SOC theme + WebSocket client connected to `/ws/alerts`.
2. **Core Views:**
   - **Threat Submission Panel:** Input observable/category/targetSector/MITRE tags; displays side-by-side **"Private (Midnight ZK)"** vs **"Public On-Chain (Cardano)"** preview before and after submission.
   - **Interactive Threat Campaign Graph:** Force-directed graph (`react-force-graph` / D3) consuming `campaign.schema.json` (`graph.nodes`, `graph.edges`), color-coded by node type and `riskScore`, showing `predictedNextSectors`.
   - **Early-Warning Alert Feed:** Real-time feed consuming `warning.schema.json` with severity badges, `recommendedMitigations`, `zkVerified` badge, and clickable `https://preprod.cardanoscan.io/transaction/<txHash>` verification links.

---

#### Hours 12–24: First Live Integration
- [ ] Connect Backend (`POST /api/threats/submit`) → live Midnight SDK + Proof Server (`localhost:6300`) → real `zkProof` & `zkNullifier`.
- [ ] Connect Backend → live Cardano Preprod tx builder (`plutus.json` + Blockfrost) → real `txHash` confirmed on Preprod.
- [ ] Connect Backend → live AI/GNN FastAPI (`localhost:8000/correlate`) → real `campaignId`, `riskScore`, and subgraph updates.
- [ ] Verify real end-to-end persistence in DB and WebSocket broadcast (zero mocked responses).

---

### Day 2: Full Integration, Hardening & Live End-to-End Verification (Hours 24–48)

#### Hours 24–34: Frontend-to-Chain & AI Wiring
- [ ] Wire Frontend Submission Form directly to `POST /api/threats/submit` with live step progress (`1. Generating Midnight ZK Proof` → `2. Anchoring on Cardano Preprod` → `3. Correlating in GNN Engine`).
- [ ] Wire Threat Graph view to `GET /api/threats/feed` & `/ws/alerts` to dynamically render new IOCs, campaign clusters, and predicted next-target sectors.
- [ ] Wire Early-Warning Feed to `GET /api/warnings` & WebSocket stream with sector filtering (`banking`, `telecom`, `healthcare`, etc.) and clickable Preprod Cardanoscan links.

#### Hours 34–42: End-to-End Testing & Hardening
- [ ] Execute full multi-organization live flow test (3 consortium member keys: e.g., Bank, Telco, Hospital):
  1. Member 1 submits phishing domain → Midnight proves membership anonymously → Cardano Preprod anchors `iocHash` + `zkNullifier` → AI Engine creates/updates campaign.
  2. Member 2 submits related C2 IP/domain → Midnight proves distinct member → Cardano anchors → GNN links both IOCs into one campaign and emits high-risk early warning for Member 3's sector.
  3. Duplicate submission test: same member resubmitting same IOC is rejected by Midnight nullifier check.
- [ ] Run automated test suites across all tracks (`aiken check`, Midnight circuit tests, `pytest` for AI Engine, Backend API integration tests, Frontend build/lint).
- [ ] Harden error handling (Cardano UTxO contention/retry, proof server timeout handling, input sanitization).

#### Hours 42–48: Deployment & Final Verification
- [ ] Containerize / deploy AI Engine, Backend, Midnight Proof Server, and Frontend to live hosting (or unified `docker-compose.yml` production stack).
- [ ] Run final smoke test against live deployed URLs + verify Cardano Preprod transactions on explorer.
- [ ] Finalize root `README.md`, system architecture diagram, and live demo walkthrough.
