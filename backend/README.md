# Backend & Orchestrator (`/backend`)

**Owner:** Person 4

## Responsibilities
- Expose REST & WebSocket API (`/api/threats/submit`, `/api/threats/feed`, `/api/warnings`).
- Orchestrate Midnight ZK proof generation, Cardano Preprod tx submission, and AI/GNN correlation.
- Persist threat records and broadcast real-time early warnings to the Frontend.

## Setup Checklist (Person 4)
1. **Configure `.env` Credentials:**
   - Obtain the shared testnet values from **Person 1** (`MIDNIGHT_WALLET_SEED`, running proof server at `http://localhost:6300`) and **Person 2** (`CARDANO_WALLET_MNEMONIC`, `CARDANO_RELAYER_KEY_HASH` (public Koios; optional `KOIOS_API_TOKEN`)).
   - See [`../wallets/README.md`](../wallets/README.md) for full details.
2. **Shared Data Contracts & AI Engine API:**
   - Validate all payloads against [`../schemas/ioc.schema.json`](../schemas/ioc.schema.json), [`../schemas/submission.schema.json`](../schemas/submission.schema.json), [`../schemas/receipt.schema.json`](../schemas/receipt.schema.json), [`../schemas/campaign.schema.json`](../schemas/campaign.schema.json), and [`../schemas/warning.schema.json`](../schemas/warning.schema.json).
   - For AI Engine (`http://localhost:8000`) request/response contracts, see [`../ai-engine/INTEGRATION.md`](../ai-engine/INTEGRATION.md).
