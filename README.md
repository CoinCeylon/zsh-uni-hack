# CyberShield Exchange

**Privacy-preserving collaborative cyber defence** powered by **Midnight** (zero-knowledge membership & selective disclosure), **Cardano** (tamper-evident threat registry & reputation), and **AI / Graph Neural Networks** (campaign correlation & early-warning prediction).

---

## Architecture

```text
[Organization / SOC]
   │  1. Submits sanitized IOC (domain, IP, file hash, TTP)
   ▼
[Midnight Compact Contract] (/contracts-midnight)
   │  2. Generates ZK proof: "Valid member, non-duplicate, within policy"
   ▼
[Cardano Aiken Contract] (/contracts-cardano)
   │  3. Anchors IOC hash, timestamp, ZK proof receipt, & reputation update
   ▼
[AI Correlation & GNN Engine] (/ai-engine)
   │  4. Links related IOCs into attack campaign graphs & scores target risk
   ▼
[Backend & Early-Warning Dashboard] (/backend, /frontend)
      5. Broadcasts actionable alerts to subscribed organizations
```

---

## Monorepo Structure

| Directory | Description |
|---|---|
| `contracts-midnight/` | Midnight Compact ZK smart contracts for anonymous member verification |
| `contracts-cardano/` | Cardano Aiken smart contracts for immutable IOC anchoring & reputation |
| `ai-engine/` | Python FastAPI + PyTorch Geometric / NetworkX GNN correlation engine |
| `backend/` | REST & WebSocket API orchestrating Midnight proofs, Cardano txs, and AI alerts |
| `frontend/` | Next.js + TailwindCSS SOC Dashboard & live threat graph |
| `schemas/` | Shared JSON schemas ([ioc.schema.json](schemas/ioc.schema.json)) |
| `scripts/` | Environment setup, toolchain installer, and verification scripts |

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
Update `.env` (copied from `.env.example`) with your:
- **Cardano Preprod** 24-word testnet mnemonic & relayer key hash (Koios requires no API key for public access)
- **Midnight Testnet** wallet seed & local proof server URL (`http://localhost:6300`)

---

## Documentation
- [System Requirements](REQUIREMENTS.md)
- [48-Hour Implementation Plan](cybershield_implementation_plan.md)
- [Shared IOC Schema](schemas/ioc.schema.json)
