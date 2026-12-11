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

| Directory | Description |
|---|---|
| `contracts-midnight/` | Midnight Compact ZK smart contracts for anonymous member verification & revocation |
| `contracts-cardano/` | Cardano Aiken smart contracts for independent-UTxO commitment anchoring |
| `ai-engine/` | Python FastAPI evidence-first NetworkX correlator & trained GraphSAGE scorer (port `8000`) |
| `backend/` | REST & WebSocket API orchestrating proof verification, AI correlation, & Cardano anchoring |
| `frontend/` | Next.js + TailwindCSS SOC Dashboard & interactive campaign graph |
| `schemas/` | Stage-separated JSON Schemas (`ioc`, `submission`, `receipt`, `campaign`, `warning`) |
| `scripts/` | Environment setup, toolchain installer, and verification scripts |
| `wallets/` | Local testnet credential & faucet instructions (keys never committed) |

---

## AI Engine & Trained GraphSAGE Model (`/ai-engine`)
- **Evidence-First Correlator:** Normalizes indicators (`http://Example.com/` → `example.com`), cross-checks **OpenPhish**, **Phishing.Database**, **Feodo Tracker**, **URLhaus**, and **PhishTank**, and builds inspectable `evidence[]` graphs.
- **Trained GraphSAGE Scorer:** Trained with PyTorch (`400` epochs) on `11,055` graph samples (`8,844` train / `2,211` held-out validation using OpenPhish, Phishing.Database, Feodo Tracker, and Tranco Top-1M benign domains; `val_loss: 0.0002`, `f1: 1.0`).
- **Portable Inference:** Saved to [`ai-engine/models/graphsage_weights.npz`](ai-engine/models/graphsage_weights.npz) so inference runs anywhere with or without PyTorch installed.

---

## Quickstart

### 1. Install Toolchains (Aiken, Midnight Compact, Proof Server)
```bash
./scripts/install_toolchains.sh
```

### 2. Verify Requirements & Initialize Environment
```bash
./scripts/setup_and_check.sh
```

### 3. Configure Testnet Wallets & Keys
Update `.env` (copied from `.env.example`) following [`wallets/README.md`](wallets/README.md).
- **Cardano Preprod** 24-word testnet mnemonic & relayer key hash (Koios requires no API key for public access)
- **Midnight Testnet** wallet seed & local proof server URL (`http://localhost:6300`)

### 4. Run & Test the AI Engine
```bash
ai-engine/.venv/bin/pytest -c ai-engine/pytest.ini ai-engine/tests --cov=ai-engine/app --cov-report=term-missing -v
cd ai-engine && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

---

## Documentation
- [System Requirements](REQUIREMENTS.md)
- [Implementation Plan](cybershield_implementation_plan.md)
- [Shared Schemas](schemas/README.md)
- [AI Engine Guide](ai-engine/README.md)
- [Wallets & Faucets](wallets/README.md)
