# AI Engine Integration Contract (`/ai-engine`)

This document describes how **Person 4 (Backend)** and **Person 5 (Frontend)** integrate with the AI Correlation Engine (`http://localhost:8000`) **without needing to read any internal Python code**.

---

## 1. Where Inputs Come From & Where Outputs Go

```text
[Person 5: Frontend] ──► [Person 4: Backend]
                              │
                              ├──► 1. Verifies ZK proof with [Person 1: Midnight]
                              │
                              ├──► 2. Sends verified IOC ──► [Person 3: AI Engine :8000]
                              │                                   │
                              │◄── 3. Returns ioc, campaign, warning ◄─┘
                              │
                              ├──► 4. Anchors commitment with [Person 2: Cardano] (uses ioc.iocHash)
                              │
                              └──► 5. Attaches cardanoTxHashes & pushes to [Person 5: Frontend]
```

| Direction | Counterparty | Transport | Schema Reference |
|---|---|---|---|
| **Input to AI Engine** | **From Person 4 (Backend)** after Midnight ZK proof verification | `POST http://localhost:8000/correlate` | Validated by `CorrelateRequest` (below) |
| **Output from AI Engine** | **To Person 4 (Backend)** (to store, trigger Cardano anchoring, & push to **Person 5 Frontend**) | JSON Response (`200 OK`) | [`ioc.schema.json`](../schemas/ioc.schema.json), [`campaign.schema.json`](../schemas/campaign.schema.json), [`warning.schema.json`](../schemas/warning.schema.json) |
| **Read Endpoints** | **To Person 4 (Backend)** / **Person 5 (Frontend)** | `GET /campaigns`, `GET /warnings`, `GET /health` | [`campaign.schema.json`](../schemas/campaign.schema.json)[], [`warning.schema.json`](../schemas/warning.schema.json)[] |

---

## 2. Endpoints & Schemas

### A. `POST /correlate`
Canonicalizes an IOC, checks external threat feeds (OpenPhish, Phishing.Database, Feodo Tracker, URLhaus, PhishTank), links it into the threat graph, and returns the updated campaign and optional early-warning alert.

#### Input JSON Schema (`CorrelateRequest`)
| Field | Type | Required | Allowed Values / Notes |
|---|---|---|---|
| `rawValue` | `string` | **Yes** | Raw or defanged indicator (`1–512` chars), e.g. `hxxps://ceylon-bank-login[.]net/auth` |
| `iocType` | `string` | No (default `"domain"`) | `"domain"`, `"ip"`, `"url"`, `"file_hash"`, `"email_pattern"`, `"asn"`, `"other"` |
| `category` | `string` | **Yes** | `"phishing"`, `"malware"`, `"c2"`, `"ransomware"`, `"credential_stuffing"`, `"ddos"`, `"other"` |
| `timestamp` | `string` | **Yes** | ISO 8601 UTC timestamp, e.g. `"2026-12-11T02:00:00Z"` |
| `targetSector` | `string \| null` | No | `"banking"`, `"telecom"`, `"healthcare"`, `"government"`, `"energy"`, `"enterprise"`, `"other"` |
| `mitreTechniques` | `string[]` | No | MITRE ATT&CK IDs matching `^T[0-9]{4}(\.[0-9]{3})?$`, e.g. `["T1566"]` |
| `ip` | `string \| null` | No | Hosting/C2 IP for infrastructure correlation, e.g. `"198.51.100.77"` |
| `asn` | `string \| null` | No | Hosting ASN, e.g. `"AS64512"` |
| `tlsCertFingerprint` | `string \| null` | No | TLS cert fingerprint for shared-certificate correlation |

#### Example Input
```json
{
  "rawValue": "hxxps://ceylon-bank-login[.]net/auth",
  "iocType": "domain",
  "category": "phishing",
  "timestamp": "2026-12-11T02:10:00Z",
  "targetSector": "telecom",
  "mitreTechniques": ["T1566"],
  "ip": "198.51.100.77",
  "asn": "AS64512",
  "tlsCertFingerprint": "cert-fp-abc123"
}
```

#### Output (`200 OK`)
Returns `{ ioc, campaign, warning, confidenceState }`:
- `ioc`: Conforms strictly to [`schemas/ioc.schema.json`](../schemas/ioc.schema.json) — pass `ioc.iocHash` to Cardano for commitment anchoring.
- `campaign`: Conforms strictly to [`schemas/campaign.schema.json`](../schemas/campaign.schema.json) — includes `evidence[]` explaining why indicators connected, `gnnExperimentalScore` (`0–100`), and `graph.{nodes, edges}` for Frontend rendering.
- `warning`: `null` if still `"unverified"`, or conforms strictly to [`schemas/warning.schema.json`](../schemas/warning.schema.json) once `"corroborated"` (Backend should append `cardanoTxHashes` before broadcasting to Frontend).
- `confidenceState`: `"unverified"` or `"corroborated"`.

#### Example Output
```json
{
  "ioc": {
    "iocHash": "9e8b...",
    "iocType": "domain",
    "canonicalValue": "ceylon-bank-login[.]net",
    "category": "phishing",
    "confidenceState": "corroborated",
    "corroborationCount": 1,
    "timestamp": "2026-12-11T02:10:00Z",
    "targetSector": "telecom",
    "mitreTechniques": ["T1566"]
  },
  "campaign": {
    "campaignId": "cmp-2026-001",
    "name": "Phishing-CMP-2026-001",
    "primaryCategory": "phishing",
    "confidenceScore": 0.99,
    "gnnExperimentalScore": 99.8,
    "confidenceState": "corroborated",
    "status": "active",
    "firstSeen": "2026-12-11T02:00:00Z",
    "lastSeen": "2026-12-11T02:10:00Z",
    "iocHashes": ["..."],
    "evidence": [
      {
        "relation": "shared_ip",
        "summary": "Indicators resolve to shared hosting IP 198.51.100.77",
        "weight": 0.85
      }
    ],
    "targetedSectors": ["banking", "telecom"],
    "mitreTechniques": ["T1566"],
    "graph": {
      "nodes": [{ "id": "cmp-2026-001", "type": "campaign", "label": "Phishing-CMP-2026-001", "confidenceScore": 0.99 }],
      "edges": [{ "source": "...", "target": "cmp-2026-001", "relation": "belongs_to", "weight": 1.0 }]
    }
  },
  "warning": {
    "warningId": "warn-cmp-2026-001",
    "campaignId": "cmp-2026-001",
    "severity": "high",
    "confidenceState": "corroborated",
    "targetSector": "all",
    "title": "Phishing-CMP-2026-001 — Corroborated Phishing Activity",
    "summary": "Correlated 2 indicator(s). Evidence: ...",
    "iocHashes": ["..."],
    "recommendedMitigations": ["Block correlated phishing domains at DNS/proxy gateways"],
    "zkVerified": true,
    "issuedAt": "2026-12-11T02:10:01Z"
  },
  "confidenceState": "corroborated"
}
```

#### Error Response (`422 Unprocessable Entity`)
Returned when `rawValue` is malformed (e.g., invalid IP, bad file hash, invalid ASN, or missing required fields):
```json
{ "detail": "Invalid domain or URL host: '...'" }
```

---

### B. `GET /campaigns`
Returns `campaign.schema.json[]` — all correlated campaigns with their `evidence[]` and `graph.{nodes, edges}`.

### C. `GET /warnings?targetSector=<sector>&severity=<severity>`
Returns `warning.schema.json[]` — filterable by `targetSector` (`banking`, `telecom`, `healthcare`, `government`, `energy`, `enterprise`, `all`) and `severity` (`low`, `medium`, `high`, `critical`).

### D. `GET /health`
Returns service readiness, active GNN backend, loaded weights status, and feed counts:
```json
{
  "status": "ok",
  "gnnBackend": "pytorch_geometric",
  "gnnWeightsLoaded": true,
  "feedStats": { "urlhaus": 0, "phishtank": 0, "openphish": 300, "phishing_db": 50000, "feodo": 5 },
  "campaignCount": 0,
  "warningCount": 0
}
```

---

## 3. State & Restart Persistence (Required for Backend Integration)

- **Current AI Engine Storage:** The AI Engine keeps its correlation graph (`self.graph`, submitted IOCs, campaigns, and warnings) **in memory** while running, and loads external threat feeds from `ai-engine/data/`. It does **not** connect directly to a database.
- **What Happens on Restart:** If the AI Engine process restarts, `campaignCount` in `GET /health` resets to `0` and previously correlated IOCs are cleared from memory.
- **Required Backend Responsibility (Person 4):**
  1. Persist all verified IOC payloads (`rawValue` or canonical observable, `iocType`, `category`, `timestamp`, `targetSector`, `mitreTechniques`, `ip`, `asn`, `tlsCertFingerprint`) in the Backend database (`cybershield.db` / PostgreSQL).
  2. On Backend startup—or whenever `GET /health` returns `campaignCount === 0` while the Backend DB has historical IOCs—**replay those stored IOCs chronologically to `POST /correlate`** so the correlation graph is rebuilt and new submissions continue linking against older ones.

---

## 4. Quick Local Smoke Test

```bash
# 1. Start the AI Engine
cd ai-engine && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000

# 2. Check health
curl -s http://localhost:8000/health | python3 -m json.tool

# 3. Correlate an IOC
curl -s -X POST http://localhost:8000/correlate \
  -H "Content-Type: application/json" \
  -d '{"rawValue":"http://Example-Phish.com/","iocType":"domain","category":"phishing","timestamp":"2026-12-11T02:00:00Z","targetSector":"banking","ip":"198.51.100.77"}' \
  | python3 -m json.tool
```
