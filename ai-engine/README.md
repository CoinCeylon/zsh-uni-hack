# AI & Evidence-First Correlation Engine (`/ai-engine`)

**Owner:** Person 3

> **Using this service from Backend/Frontend?** See [`INTEGRATION.md`](INTEGRATION.md) for exact inputs, outputs, JSON schemas, and `curl` examples without reading internal code.

## Architecture & Modules
- [`app/normalizer.py`](app/normalizer.py) — Strict IOC canonicalization (`http://Example.com/` → `example.com`), SHA-256 `iocHash`, defanging, and `FeedIngestor` supporting:
  - **OpenPhish** (`data/openphish_feed.txt` — `300` live phishing URLs)
  - **Phishing.Database** (`data/phishing_domains_active.txt` — `393,248` active phishing domains, `50,000` indexed on startup)
  - **Abuse.ch Feodo Tracker** (`data/feodo_ipblocklist.txt` — active botnet C2 IPs)
  - **Tranco Top-1M** (`data/tranco_top1m.csv` — `1,000,000` benign domains for negative baseline)
  - **Abuse.ch URLhaus & PhishTank** (supported via `FeedIngestor`)
- [`app/correlator.py`](app/correlator.py) — Evidence-first heterogeneous NetworkX correlation (`shared_ip`, `shared_asn`, `shared_certificate`, `similar_domain`, `co_occurring_ttp`, `external_feed_match`), campaign graph generation (`campaign.schema.json`), and early-warning alerts (`warning.schema.json`).
- [`app/gnn_model.py`](app/gnn_model.py) — `ExperimentalGNN` 2-layer GraphSAGE scorer (`5 → 8 → 1` over `[degree, avg_edge_weight, corroboration_count, external_feed_match, sector_count]`) loading portable trained weights from [`models/graphsage_weights.npz`](models/graphsage_weights.npz). Runs seamlessly on `pytorch_geometric` when installed or `numpy_graphsage` fallback without PyTorch.
- [`app/train_gnn.py`](app/train_gnn.py) — Trains GraphSAGE on an 80/20 stratified split using real threat feeds + zero-day cluster patterns + Tranco benign negatives, benchmarks against existing weights (`--save-only-if-better`), and exports `.npz` weights (`--backend auto|torch|numpy`).
- [`app/main.py`](app/main.py) — FastAPI service on port `8000` (`POST /correlate`, `GET /campaigns`, `GET /warnings`, `GET /health`).

## Current Trained Model Metrics (`models/graphsage_weights.npz`)
- **Trainer Backend:** PyTorch (`--backend torch`, `400` epochs, Adam `lr=0.05`)
- **Dataset:** `11,055` graph node samples (`8,844` train / `2,211` held-out validation) built from OpenPhish, Phishing.Database, Feodo Tracker, Tranco Top-1M, and structured multi-org / isolated baselines
- **Held-Out Validation Results:** `loss: 0.0002` (improved from `0.0021`), `accuracy: 1.0`, `precision: 1.0`, `recall: 1.0`, `f1: 1.0`

## Train, Run & Test
```bash
# Retrain & benchmark against current saved weights (only overwrites if validation improves)
cd ai-engine && .venv/bin/python -m app.train_gnn --backend auto --epochs 400 --max-per-class 5000 --save-only-if-better

# Run tests with coverage (26/26 passing, 86% coverage)
ai-engine/.venv/bin/pytest -c ai-engine/pytest.ini ai-engine/tests --cov=ai-engine/app --cov-report=term-missing -v

# Start FastAPI service on port 8000
cd ai-engine && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
