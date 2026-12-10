# AI & GNN Correlation Engine (`/ai-engine`)

**Owner:** Person 3

## Responsibilities
- Ingest and normalize threat indicators (IPs, domains, hashes, MITRE ATT&CK tags).
- Build threat correlation graph & GNN campaign-clustering model (PyTorch Geometric / NetworkX).
- Expose FastAPI endpoints (`/correlate`, `/warnings`) for real-time risk scoring.
