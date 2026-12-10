# CyberShield Exchange — Implementation Plan

## 1. Overview
**CyberShield Exchange** is a privacy-preserving collaborative cyber-defence platform where organizations (banks, telcos, hospitals, enterprises) share threat intelligence indicators (IOCs) without exposing their identity, internal infrastructure, or breach details.

- **Midnight (Compact):** Zero-knowledge membership & selective disclosure proofs (prove a threat report comes from an authorized organization without revealing which one).
- **Cardano (Aiken):** Tamper-evident registry of threat indicator hashes, timestamps, contributor reputation/staking, and verified alert distribution.
- **AI / Correlation Engine (Python + PyTorch Geometric / NetworkX):** Correlates submitted indicators across organizations using Graph Neural Networks (GNNs) to detect coordinated campaigns and predict likely next targets.

---

## 2. System Architecture

```text
[Organization / SOC]
   │  1. Submits sanitized IOC (domain, IP, file hash, TTP)
   ▼
[Midnight Compact Contract]
   │  2. Generates ZK proof: "Valid member, non-duplicate, within policy"
   ▼
[Cardano Aiken Contract]
   │  3. Anchors IOC hash, timestamp, ZK proof receipt, & reputation update
   ▼
[AI Correlation & GNN Engine]
   │  4. Links related IOCs into attack campaign graphs & scores target risk
   ▼
[Early-Warning Dashboard & API]
      5. Broadcasts actionable alerts to subscribed organizations
```

---

## 3. Core Components & Tech Stack

| Layer | Technology | Responsibility |
|---|---|---|
| **Privacy / ZK** | Midnight (Compact) | Anonymous member verification, selective disclosure of threat metadata |
| **Settlement / Audit** | Cardano (Aiken + Lucid/Mesh) | Immutable IOC registry, timestamps, reputation/staking logic |
| **AI / Graph Engine** | Python, FastAPI, NetworkX / PyTorch Geometric | IOC correlation, campaign clustering, next-target risk scoring |
| **Backend API** | Node.js / TypeScript or FastAPI | Orchestrates Midnight proofs, Cardano tx submission, and alert feeds |
| **Frontend** | Next.js / React + TailwindCSS | SOC dashboard, threat graph visualization, alert feed, submission UI |

---

## 4. 48-Hour Parallel Execution Plan (5 People + AI Agents — Full Production Build, No Simulations)

To deliver the **complete, live end-to-end system** in 2 days without cutting any features, work is split into **5 parallel tracks** executed simultaneously with AI coding agents handling boilerplate, test generation, and integration scaffolding.

### Team & AI Agent Allocation

| Member | Track | Core Deliverables (Real & Live) |
|---|---|---|
| **Person 1** | **Midnight Privacy Layer** (`/contracts-midnight`) | Live Compact smart contract on Midnight testnet, ZK membership Merkle tree, real proof generation & verification CLI/SDK |
| **Person 2** | **Cardano Settlement Layer** (`/contracts-cardano`) | Live Aiken validator on Cardano Preprod testnet, Lucid/Mesh tx builder, real on-chain IOC anchoring & reputation state |
| **Person 3** | **AI & GNN Engine** (`/ai-engine`) | Real PyTorch Geometric / NetworkX GNN pipeline trained on real/public threat feeds (e.g., Abuse.ch / PhishTank), live FastAPI inference |
| **Person 4** | **Backend & Orchestrator** (`/backend`) | Real REST/WebSocket API, PostgreSQL/SQLite persistence, live integration with Midnight SDK, Cardano tx submission, & AI engine |
| **Person 5** | **Frontend SOC Dashboard** (`/frontend`) | Full Next.js + TailwindCSS SOC UI, live threat submission, interactive D3/Force-Graph campaign view, real-time WebSocket alert feed |

---

### Day 1: Core Build & Live Testnet Deployment (Hours 0–24)

- **Hours 0–2 (Kickoff & Contracts/Schemas Lock):**
  - Lock shared JSON schemas for IOCs (`iocHash`, `category`, `timestamp`, `zkProof`, `txHash`, `campaignId`, `riskScore`).
  - Initialize monorepo (`/contracts-midnight`, `/contracts-cardano`, `/ai-engine`, `/backend`, `/frontend`) and provision Midnight + Cardano Preprod wallets.
- **Hours 2–12 (Parallel Build — AI-Accelerated):**
  - **Person 1 (Midnight):** Write & compile Compact contract (`submitThreatProof`), deploy to Midnight testnet, expose proof-generation helper.
  - **Person 2 (Cardano):** Write & test Aiken validator (`ioc_registry.ak`), deploy to Cardano Preprod, build Lucid/Mesh off-chain tx builder.
  - **Person 3 (AI/GNN):** Ingest real threat datasets (e.g., URLhaus/PhishTank), build graph constructor + GNN campaign-clustering & next-target risk model, expose FastAPI `/correlate` and `/warnings` endpoints.
  - **Person 4 (Backend):** Build `/api/threats/submit`, `/api/threats/feed`, and `/api/warnings` with real DB storage and WebSocket/SSE alert broadcasting.
  - **Person 5 (Frontend):** Build SOC Dashboard layout, Threat Submission form (with live Midnight/Cardano status indicators), Interactive Threat Graph, and Early-Warning Feed.
- **Hours 12–24 (First Live Integration):**
  - Connect Backend → Midnight testnet proof generation → Cardano Preprod tx submission.
  - Connect Backend → live AI/GNN FastAPI service.
  - Verify real end-to-end data flow in staging (no mocked responses).

---

### Day 2: Full Integration, Hardening & Live End-to-End Verification (Hours 24–48)

- **Hours 24–34 (Frontend-to-Chain & AI Wiring):**
  - Wire Frontend directly to Backend WebSockets/API.
  - Display real Midnight ZK proof verification badges and clickable Cardano Preprod explorer links (`cardanoscan.io`) on every threat submission.
  - Render live GNN-clustered attack campaigns and sector risk scores in the interactive graph.
- **Hours 34–42 (End-to-End Testing & Edge Cases):**
  - Run full integration tests across all 5 layers: real IOC submission → real Midnight ZK proof → real Cardano Preprod tx → real GNN clustering → real-time early-warning broadcast.
  - Fix latency bottlenecks, error handling, and UI polish.
- **Hours 42–48 (Deployment & Final Verification):**
  - Deploy Backend, AI Engine, and Frontend to live hosting.
  - Finalize `README.md`, architecture diagram, and live walkthrough.
