# CyberShield Exchange — Shared Schemas (`/schemas`)

This directory is the **single source of truth** for data contracts across all 5 parallel tracks (`contracts-midnight`, `contracts-cardano`, `ai-engine`, `backend`, and `frontend`).

Each workflow stage has its own schema to prevent circular dependencies and keep private ZK proof artifacts separate from public IOC intelligence and Cardano commitments.

## Schema Inventory

| Stage | File | Purpose |
|---|---|---|
| **1. Threat Indicator** | [`ioc.schema.json`](ioc.schema.json) | Canonical threat indicator metadata & `confidenceState` (`unverified`, `corroborated`, `validated`) |
| **2. Privacy Verification** | [`submission.schema.json`](submission.schema.json) | Midnight `zkProof`, domain-separated `zkNullifier`, `merkleRoot`, and backend state machine |
| **3. On-Chain Receipt** | [`receipt.schema.json`](receipt.schema.json) | Minimal Cardano Preprod commitment (`iocCommitment`, `category`, `timeWindow`, `zkNullifier`, `txHash`) — zero contributor identity |
| **4. Campaign Correlation** | [`campaign.schema.json`](campaign.schema.json) | Explainable infrastructure/feed evidence (`evidence[]`), graph topology, and optional experimental GNN score |
| **5. Early Warning** | [`warning.schema.json`](warning.schema.json) | Actionable sector alerts, `recommendedMitigations`, `cardanoTxHashes`, and `zkVerified` status |

---

## Backend Orchestration Pipeline

```text
Receive → Validate & Canonicalize IOC (ioc.schema.json)
       → Check Existing Intelligence / Global Deduplication
       → Verify Midnight Membership Proof (submission.schema.json)
       → Persist Verified Submission (PRIVACY_VERIFIED)
       → AI Evidence Correlation & Confidence Assessment (campaign.schema.json)
       → Cardano Relayer Anchoring (receipt.schema.json)
       → Publish Early-Warning Alert (warning.schema.json)
```

---

## Validation

All schemas target **JSON Schema Draft 2020-12**. Validate syntax before committing:

```bash
python3 -m json.tool schemas/ioc.schema.json >/dev/null
python3 -m json.tool schemas/submission.schema.json >/dev/null
python3 -m json.tool schemas/receipt.schema.json >/dev/null
python3 -m json.tool schemas/campaign.schema.json >/dev/null
python3 -m json.tool schemas/warning.schema.json >/dev/null
```
