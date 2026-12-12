# Backend & Orchestrator (`/backend`)

**Owner:** Person 4

## Overview
Node.js + TypeScript REST & WebSocket backend orchestrating:
1. **Validation & Canonicalization** (`src/schemas/canonicalizer.ts`, `src/schemas/schema-validator.ts`) aligned with `ai-engine/app/normalizer.py` and `/schemas/*.schema.json` (Ajv Draft 2020-12).
2. **Privacy Verification** (`src/adapters/midnight.ts`) via `@cybershield/midnight` (`live` mode) or `MockMidnightVerifier` (`mock` mode) with persistent `nullifiers` and `midnight_state` tables in SQLite.
3. **AI Correlation & Restart Replay** (`src/adapters/ai-engine.ts`) calling `POST /correlate` on FastAPI (`:8000`) and automatically replaying stored historical IOCs chronologically if `GET /health` reports `campaignCount === 0`.
4. **Cardano Relayer Settlement** (`src/adapters/cardano.ts`, `src/db/anchor-store.ts`) implementing a durable `SqliteAnchorStore` (`AnchorStore`) for `@cybershield/cardano-settlement` with single-pending-anchor enforcement, atomic pre-broadcast persistence, and bounded exponential backoff retries.
5. **REST & WebSocket Delivery** (`src/routes/`, `src/ws/alerts-ws.ts`) exposing all 19 endpoints from `frontend/ApiEndPoints.md` plus `WS /ws/alerts` with strict role/sector scoping and zero-PII intake logging.

## Workflow State Machine
```text
RECEIVED → VALIDATED → PRIVACY_VERIFIED → CORRELATED → ANCHORED → PUBLISHED
                                                                 ↘ REJECTED
```

## Setup & Commands
1. Build the Cardano settlement SDK once:
   ```bash
   npm install --prefix contracts-cardano/offchain
   npm run build --prefix contracts-cardano/offchain
   ```
2. Install, typecheck, test, and build the backend:
   ```bash
   npm install --prefix backend
   npm run typecheck --prefix backend
   npm run test:coverage --prefix backend
   npm run build --prefix backend
   ```
3. Configure `.env` at the repository root (copied from `.env.example`) and run:
   ```bash
   npm run dev --prefix backend
   ```
4. To connect the Next.js frontend to the backend, start the frontend with `BACKEND_URL=http://localhost:4000`:
   ```bash
   BACKEND_URL=http://localhost:4000 npm run dev --prefix frontend
   ```
