# CyberShield Exchange

**Privacy-preserving collaborative cyber defence** powered by **Midnight** (zero-knowledge membership & selective disclosure), **Cardano** (tamper-evident commitment receipts), and **AI / Evidence-First Graph Correlation** (explainable infrastructure correlation & GraphSAGE scoring).

---

## Architecture

```text
[Organization / SOC]
   │  1. Submits sanitized IOC + Midnight ZK proof (ioc.schema.json)
   ▼
[Backend: Canonicalize, Deduplicate & Verify Proof] (/backend, /contracts-midnight)
   │  2. Verifies ZK proof against active membersRoot & member zkNullifier
   ▼
[AI Correlation & GraphSAGE Engine] (/ai-engine)
   │  3. Links IOCs via IP/ASN/TLS/domain/feeds (campaign.schema.json) + GraphSAGE score
   ▼
[Cardano Relayer Anchoring] (/contracts-cardano)
   │  4. Anchors minimal salted commitment & nullifier on Preprod (receipt.schema.json)
   ▼
[Early-Warning Dashboard] (/frontend)
      5. Broadcasts actionable alerts (warning.schema.json) via REST + WebSocket
```

---

## Monorepo Structure

| Directory | Description | Docs |
|---|---|---|
| `contracts-midnight/` | Midnight Compact ZK smart contracts & SDK | [README](contracts-midnight/README.md) |
| `contracts-cardano/` | Cardano Aiken validator & Lucid off-chain relayer | [README](contracts-cardano/README.md) |
| `ai-engine/` | Python FastAPI evidence-first NetworkX correlator & trained GraphSAGE scorer (`:8000`) | [README](ai-engine/README.md), [Integration](ai-engine/INTEGRATION.md) |
| `backend/` | Express + SQLite + WebSocket API orchestrating proofs, AI, & Cardano (`:4000`) | [README](backend/README.md) |
| `frontend/` | Next.js + TailwindCSS SOC Dashboard & live threat graph (`:3000`) | [README](frontend/README.md) |
| `schemas/` | Stage-separated JSON Schemas (`ioc`, `submission`, `receipt`, `campaign`, `warning`) | [README](schemas/README.md) |
| `scripts/` | Toolchain installers, full monorepo setup, & unified dev runner | — |
| `wallets/` | Local testnet credential & faucet instructions (keys never committed) | [README](wallets/README.md) |

---

## Quickstart

### 1. Install Blockchain Toolchains (Optional for Contract Developers)
Installs Aiken (`aiken`), Midnight Compact (`compact`), and pulls the Midnight Proof Server Docker image:
```bash
./scripts/install_toolchains.sh
```

### 2. Install & Build All Modules (One Command)
Sets up `.env`, Python `.venv` (`ai-engine`), builds `contracts-cardano/offchain`, compiles/builds `contracts-midnight` (when `compact` is available), links & builds `backend`, and installs `frontend`:
```bash
./scripts/install_all.sh
```

### 3. Configure `.env` (Demo Mode vs. Live Mode)
`.env` is created automatically from [`.env.example`](.env.example).

- **Default (Demo / Mock Adapters):** `CARDANO_MODE=mock`, `MIDNIGHT_MODE=mock`, `AI_ENGINE_MODE=mock` — runs full Frontend, Backend, SQLite (`backend/cybershield.db`), Auth, and WebSockets locally with no external chains required.
- **Live Mode:** Update `.env` following [`wallets/README.md`](wallets/README.md) and set:
  ```env
  AI_ENGINE_MODE=live
  CARDANO_MODE=live
  MIDNIGHT_MODE=live
  ```
  *(For Midnight live mode, also run the Proof Server: `docker run -p 6300:6300 midnightnetwork/proof-server:latest`.)*

### 4. Start Frontend & Backend Together (One Command)
```bash
./scripts/start_dev.sh
```
- Starts **Backend** (`http://localhost:4000`) and **Frontend** (`http://localhost:3000`).
- Automatically starts the **AI Engine** (`http://localhost:8000`) if `AI_ENGINE_MODE=live` in `.env`, or pass `--with-ai` explicitly:
  ```bash
  ./scripts/start_dev.sh --with-ai
  ```

---

## Testing Across Modules

```bash
# AI Engine (Python pytest + coverage)
ai-engine/.venv/bin/pytest -c ai-engine/pytest.ini ai-engine/tests --cov=ai-engine/app --cov-report=term-missing -v

# Backend (typecheck, tests + coverage, build)
npm run typecheck --prefix backend
npm run test:coverage --prefix backend
npm run build --prefix backend

# Cardano (Aiken + off-chain tests)
(cd contracts-cardano && aiken check)
npm run test:offline --prefix contracts-cardano/offchain

# Midnight (SDK tests)
npm test --prefix contracts-midnight

# Frontend (typecheck, lint, tests)
npm run typecheck --prefix frontend
npm run lint --prefix frontend
npm test --prefix frontend
```

---

## AI Engine & Trained GraphSAGE Model (`/ai-engine`)
- **Evidence-First Correlator:** Normalizes indicators (`http://Example.com/` → `example.com`), cross-checks **OpenPhish**, **Phishing.Database**, **Feodo Tracker**, **URLhaus**, and **PhishTank**, and builds inspectable `evidence[]` graphs.
- **Trained GraphSAGE Scorer:** Trained with PyTorch (`400` epochs) on `11,055` graph samples (`8,844` train / `2,211` held-out validation using OpenPhish, Phishing.Database, Feodo Tracker, and Tranco Top-1M benign domains; `val_loss: 0.0002`, `f1: 1.0`).
- **Portable Inference:** Saved to [`ai-engine/models/graphsage_weights.npz`](ai-engine/models/graphsage_weights.npz) so inference runs anywhere with or without PyTorch installed.

---

## Documentation
- [System Requirements](REQUIREMENTS.md)
- [Implementation Plan](cybershield_implementation_plan.md)
- [Shared Schemas](schemas/README.md)
- [AI Engine Guide](ai-engine/README.md) & [Integration Contract](ai-engine/INTEGRATION.md)
- [Wallets & Faucets](wallets/README.md)
