# CyberShield Exchange — Shared Schemas (`/schemas`)

This directory is the **single source of truth** for data contracts across all 5 parallel tracks (`contracts-midnight`, `contracts-cardano`, `ai-engine`, `backend`, and `frontend`).

## Schema Inventory

| Schema | File | Produced By | Consumed By |
|---|---|---|---|
| **IOC Submission & Alert** | [`ioc.schema.json`](ioc.schema.json) | Frontend / SOC → Backend → Midnight → Cardano | AI Engine, Backend, Frontend |
| **Attack Campaign & Graph** | [`campaign.schema.json`](campaign.schema.json) | AI/GNN Engine (`/correlate`) | Backend (`/api/threats/feed`), Frontend Threat Graph |
| **Early-Warning Alert** | [`warning.schema.json`](warning.schema.json) | AI/GNN Engine (`/warnings`) → Backend WebSocket | Backend (`/api/warnings`), Frontend Alert Feed |

---

## Lifecycle of Fields Across Tracks

1. **Frontend / SOC → Backend (`POST /api/threats/submit`):**
   - Required: `iocHash`, `category`, `timestamp`
   - Optional context (sanitized, zero PII): `iocType`, `sanitizedValue`, `targetSector`, `mitreTechniques`
2. **Midnight Layer (`/contracts-midnight`):**
   - Attaches: `zkProof`, `zkNullifier` (proves valid consortium member & prevents replay without revealing org identity)
3. **Cardano Layer (`/contracts-cardano`):**
   - Anchors `iocHash`, `category`, `timestamp`, `zkNullifier` on Cardano Preprod and returns `txHash`
4. **AI / GNN Engine (`/ai-engine`):**
   - Assigns `campaignId` and `riskScore` onto the IOC record
   - Produces/updates a [`campaign.schema.json`](campaign.schema.json) object (with `graph.nodes`, `graph.edges`, and `predictedNextSectors`)
   - Emits [`warning.schema.json`](warning.schema.json) alerts when campaign risk or sector targeting crosses threshold

---

## Validation

All schemas target **JSON Schema Draft 2020-12**. Validate changes before committing:

```bash
python3 -m json.tool schemas/ioc.schema.json >/dev/null
python3 -m json.tool schemas/campaign.schema.json >/dev/null
python3 -m json.tool schemas/warning.schema.json >/dev/null
```
