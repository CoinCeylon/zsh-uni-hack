# CyberShield Exchange

**Privacy-preserving collaborative cyber defence** powered by **Midnight** (zero-knowledge membership & selective disclosure), **Cardano** (tamper-evident commitment receipts), and **AI / Evidence-First Graph Correlation** (explainable infrastructure correlation & GraphSAGE scoring).

---

## Quick Start for Judges (Docker — Zero Local Tooling Needed)

> **Only Docker is required on your machine.** No Node.js, Python, Aiken, or Midnight Compact installation is needed. Host port `6300` stays free for the CyberShield Companion.

### Step 1: Start the Full Stack
1. Clone the repository and place your evaluation `.env` in the repo root *(or copy `.env.example` for local mock mode)*:
   ```bash
   git clone https://github.com/CoinCeylon/zsh-uni-hack.git
   cd zsh-uni-hack
   # Place the provided evaluation .env in this folder
   ```
   - **Selecting a contract address (for multiple evaluators):** If a separate list of unused `MIDNIGHT_CONTRACT_ADDRESS` values was provided with `.env`, pick **one unused address** from that file and paste it into `MIDNIGHT_CONTRACT_ADDRESS=` in `.env` before starting Docker (so your fresh database matches a clean on-chain contract).
   - *(If setting up your own fresh `.env` without the provided one, generate `MIDNIGHT_ADMIN_SECRET` and `MIDNIGHT_PRIVATE_STATE_PASSWORD` with `openssl rand -hex 32`; if using a pre-deployed `MIDNIGHT_CONTRACT_ADDRESS`, keep its matching `MIDNIGHT_ADMIN_SECRET`.)*
2. Build and start all services (`proof-server`, `ai-engine`, `backend`, `frontend`):
   ```bash
   docker compose up --build
   ```
   *(If any host port is already busy on your machine, override it without editing Compose: `FRONTEND_PORT=3001 BACKEND_PORT=4001 docker compose up --build`.)*
3. Open **[http://localhost:3000](http://localhost:3000)** once the services are healthy.

### Step 2: Website & Companion Walkthrough (Live Verification)
1. **Onboard an Analyst Account:**
   - Open [http://localhost:3000](http://localhost:3000) and **Request analyst access** (or sign in as Admin with `ADMIN_BOOTSTRAP_USERNAME` / `ADMIN_BOOTSTRAP_PASSWORD` from `.env` and approve the analyst request).
   - Open the generated **invitation link** in a private/new browser tab, sign in with the temporary credentials shown after approval, and set your new password.
   > **Note on invitation emails:** Local/HTTP runs (`http://localhost:3000`) do not send invitation emails because HTTPS (`CYBERSHIELD_PUBLIC_URL`) and `INVITATION_MAIL_FROM` are not configured. Copy the **invitation link and temporary password directly from the Admin approval screen** instead.
2. **Download & Set Up CyberShield Companion (from the Website):**
   - Go to **Log event** (or the Companion download card in the web app) and download **both**:
     1. The **CyberShield Companion** installer for your OS (`Linux AppImage`, `Windows .exe`, or `macOS .dmg`).
     2. The **Companion setup file** (configuration file).
   - Install and open **CyberShield Companion**, load the downloaded **setup file**, complete the Docker Proof Server check (uses `127.0.0.1:6300`), and **trust `http://localhost:3000`**.
3. **Enroll Device & Submit an Indicator:**
   - Back on the website, click **Log event → Set up this device** to enroll your workstation's Midnight credential.
   - Submit a synthetic indicator (e.g., `Indicator type: Domain`, `Sanitized indicator: preview-smoke.example` or `Url: https://www.example.com/`), pick a detection time, and click **Submit indicator**.
   - Wait for status **Published**, then inspect the correlated **Campaign Graph**, **GraphSAGE score**, **Early-Warning alert**, and the clickable **Cardano Preprod** transaction receipt.

---

## Architecture

1. A CyberShield admin approves an analyst. The analyst enrolls a device through Companion, and the backend updates membership on Midnight Preview.
2. Companion uses a local Midnight proof server (`127.0.0.1:6300`) to prove membership for a specific report. The analyst's private device credential stays on the workstation.
3. The backend sponsors the Midnight transaction and waits for the deployed contract to record the report commitment. It checks that commitment before passing the report to the AI correlation engine.
4. The backend anchors a salted indicator commitment on Cardano Preprod and publishes the result with the confirmed receipt. Authorized analysts can see the warning and related campaign evidence.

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

## Local Development (Without Docker)

### 1. Start from a fresh clone
Install Git, Node.js 22 with npm, and Python 3 with `venv`. For live testing, also install Docker and the [Midnight Compact CLI](https://docs.midnight.network/getting-started/installation) (**0.37.0**). Aiken is optional because the repo includes a compiled Cardano blueprint.

```bash
git clone https://github.com/CoinCeylon/zsh-uni-hack.git
cd zsh-uni-hack

# Required for the live Preview flow
compact update 0.37.0
compact compile --version

cp .env.example .env
chmod 600 .env
bash scripts/install_all.sh
```

Set a private `ADMIN_BOOTSTRAP_PASSWORD` of at least 12 characters in `.env`. Choose the default **Skip** option if the installer asks about PyTorch—the app uses the saved model for inference.

### 2. Run the local demo (Mock Mode)
Keep `MIDNIGHT_MODE=mock`, `CARDANO_MODE=mock`, and `AI_ENGINE_MODE=mock` from [.env.example](.env.example). Run `bash scripts/start_dev.sh` and open [CyberShield](http://localhost:3000) (backend on `4000`).

### 3. Run the full live testnet flow (Without Docker Compose)
1. **Fund two dedicated test wallets.** Get tNIGHT for the **Midnight Preview** wallet and register it for DUST generation. Fund a 24-word **Cardano Preprod** wallet with test ADA. Follow the [wallet setup guide](wallets/README.md) for both faucets and the command to derive the Cardano payment key hash.
2. **Configure `.env`.** Generate two independent values with `openssl rand -hex 32` for the Midnight admin secret and private-state password:

   ```dotenv
   MIDNIGHT_MODE=live
   MIDNIGHT_NETWORK=preview
   MIDNIGHT_CONTRACT_ADDRESS=
   MIDNIGHT_ADMIN_SECRET='<first generated value>'
   MIDNIGHT_PRIVATE_STATE_PASSWORD='<second generated value>'
   MIDNIGHT_WALLET_SEED='<funded Midnight Preview wallet mnemonic>'
   MIDNIGHT_PROOF_SERVER_URL=http://127.0.0.1:6302

   CARDANO_MODE=live
   CARDANO_NETWORK=Preprod
   CARDANO_WALLET_MNEMONIC='<funded Cardano Preprod wallet mnemonic>'
   CARDANO_RELAYER_KEY_HASH='<matching public payment key hash>'
   KOIOS_API_TOKEN=

   AI_ENGINE_MODE=live
   AI_ENGINE_URL=http://127.0.0.1:8000
   DATABASE_URL=sqlite:./cybershield-preview.db
   ```

3. **Start the backend proof server (`6302`) and deploy.** Use port `6302` on the backend host so Companion can start its own container on `6300` on the same machine:

   ```bash
   docker run -d --rm --name cybershield-backend-proof \
     -p 127.0.0.1:6302:6300 midnightntwrk/proof-server:9.0.2
   curl -fsS http://127.0.0.1:6302/health
   node --env-file=.env contracts-midnight/dist/scripts/deploy.js
   ```

   Copy the printed `MIDNIGHT_CONTRACT_ADDRESS` into `.env`, check Cardano funding, and start the stack:

   ```bash
   npm run wallet:check --prefix contracts-cardano/offchain
   bash scripts/start_dev.sh
   ```

4. **Build and open Companion (or download from the website).** Download the pre-built installer from the web app (**Download CyberShield Companion**), or build and run it locally from `desktop/` ([Companion packaging guide](desktop/README.md)):

   ```bash
   npm ci --prefix desktop
   npm run build --prefix desktop
   npm start --prefix desktop
   ```

### Single-Machine Troubleshooting (Port `6300` & Clean Reset)
- **Port `6300` already in use:** Companion manages its own Proof Server container on `6300`. Always run Backend's Proof Server on `6302` (`MIDNIGHT_PROOF_SERVER_URL=http://127.0.0.1:6302`) or via `docker compose up`, and free `6300` if occupied:
  ```bash
  docker rm -f $(docker ps -q --filter "publish=6300")
  ```
- **Clean Reset (Local Dev):** If you wipe `backend/cybershield*.db`, also deploy a fresh `MIDNIGHT_CONTRACT_ADDRESS` (`node --env-file=.env contracts-midnight/dist/scripts/deploy.js`) and remove old Companion profiles (`~/.config/cybershield-companion` / `~/.config/"CyberShield Companion"`).

### URL settings

| Setting | What to put there |
|---|---|
| `MIDNIGHT_PROOF_SERVER_URL` | Backend proof server URL (`http://proof-server:6300` inside Compose, or `http://127.0.0.1:6302` locally). |
| `AI_ENGINE_URL` | Backend's AI service URL (`http://ai-engine:8000` inside Compose, or `http://127.0.0.1:8000` locally). |
| `CYBERSHIELD_PUBLIC_URL` and `INVITATION_MAIL_FROM` | HTTPS frontend URL and sender address for hosted invitation emails via sendmail. Leave both blank for manual invitations in local testing. |
| `CORS_ORIGIN` | Allowed frontend origins. Defaults to loopback origins for local/Compose testing. |
| `COMPANION_LINUX_X64_URL`, `COMPANION_WINDOWS_X64_URL`, `COMPANION_MACOS_ARM64_URL`, `COMPANION_MACOS_X64_URL` | Direct HTTPS download URLs for the four supported platforms (`v0.2.1` release assets). |
| `COMPANION_RELEASE_DIR` or `COMPANION_LINUX_APPIMAGE` | Optional absolute local path for serving installer files. The frontend also checks `desktop/release/` by default. |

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
NODE_OPTIONS=--experimental-transform-types npm run test:offline --prefix contracts-cardano/offchain

# Midnight SDK tests with a running local proof server
MIDNIGHT_PROOF_SERVER_URL=http://127.0.0.1:6302 npm test --prefix contracts-midnight

# Frontend (start the local demo before running the HTTP tests)
npm run typecheck --prefix frontend
npm run lint --prefix frontend
NODE_OPTIONS=--experimental-strip-types npm test --prefix frontend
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
