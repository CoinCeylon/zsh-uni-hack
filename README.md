# CyberShield Exchange

**Team Zsh, University of Moratuwa** · [UniHack 2026](https://www.coinceylon.com/unihack2026/) · Blockchain for Real-World Adoption

CyberShield Exchange helps security teams warn each other about suspicious activity. Analysts can share a domain or URL, see how it relates to earlier reports and confirm that the report came from an approved member without publicly naming the contributor.

**[Watch the demo on YouTube](https://www.youtube.com/playlist?list=PLH-KR-Gxl_EI)** · [Apache 2.0 licence](LICENSE)

[Run the local demo](#run-the-local-demo) · [Verify a testnet report](#verify-a-testnet-report) · [Developer setup](#developer-setup)

## The problem with sharing threat intelligence

A bank spots a phishing email impersonating a hospital. Forwarding the email could expose a customer’s personal details. An anonymous tip, on the other hand, gives the hospital little reason to trust the warning.

With CyberShield, the bank shares the suspicious domain, detection time and target sector while keeping the email private. The hospital’s security team can review related reports and search its own logs for the domain.

## How CyberShield works

The prototype uses Midnight to verify membership and Cardano to give members a public record of publication. The analysis takes place off-chain.

1. **Verify the contributor.** An administrator approves the analyst, who then enrolls a device. [CyberShield Companion](desktop/README.md) uses a private credential on that device to generate a zero-knowledge proof of membership for the report. The backend pays for the [Midnight Preview](contracts-midnight/README.md) transaction and checks that the contract recorded the report.
2. **Find related activity.** The [analysis engine](ai-engine/README.md) standardizes the indicator, checks threat feeds and looks for links to earlier observations. Analysts can inspect those links in a campaign graph alongside a score from the GraphSAGE model.
3. **Record a receipt.** An authorized service submits a salted commitment to [Cardano Preprod](contracts-cardano/README.md). This cryptographic record lets members check the transaction independently of CyberShield’s database. Once the receipt is confirmed, CyberShield publishes the result to authorized users.

### Privacy and verification limits

The public receipt contains neither the reported domain nor the analyst’s identity. Administrators know who enrolled, and the backend and analysis engine process the submitted indicator. Unusual details or timing could still reveal the source. Analysts should remove personal information before sharing a report.

Cardano verifies that the authorized service issued the receipt. It relies on CyberShield to check the Midnight proof. **A verified report can still be wrong.** Analysts use the supporting evidence to decide whether a domain is malicious.

## Business value and adoption

An early warning gives security teams a chance to investigate a threat before it reaches their own users. Related reports help analysts prioritize leads and avoid repeating work that another team has already done.

Banks, hospitals and universities can use CyberShield alongside their existing incident response tools. Organizations that already share alerts can start with a small set of approved indicators, such as suspicious domains, and expand access as more partners join.

## Run the local demo

You’ll need Git and Docker with Compose. Use synthetic data only.

```bash
git clone https://github.com/CoinCeylon/zsh-uni-hack.git
cd zsh-uni-hack
```

Choose **Judge evaluation** or **Mock demo** before starting the services.

### Judge evaluation

Check the **unihack@coinceylon.com** mailbox for the three attachments from Team Zsh. Keep the files private and out of Git.

| Attachment | What to do |
|---|---|
| `.env` | Save the supplied configuration as `./.env` in the repository root. It includes the testnet credentials. |
| `midnight-contract-address.txt` | Choose **one unused address** and set `MIDNIGHT_CONTRACT_ADDRESS` in `./.env` to that address. |
| `.midnight-preview-cache.json` (optional) | Save it as `./wallets/.midnight-preview-cache.json` to skip the initial wallet sync, which usually takes about five minutes. |

> If you plan to change the code or adjust the configuration beyond the steps above, please review [Developer setup](#developer-setup) first.

Keep the supplied `MIDNIGHT_ADMIN_SECRET` unchanged. The pre-deployed contracts only work with that secret. If you change it, [deploy a new contract](#configure-midnight-preview-and-cardano-preprod-without-compose).

Continue to [Start the services](#start-the-services).

### Mock demo

For a simulated run without the attachments, a wallet or Companion, copy `.env.example` to `.env` in a fresh clone. Set `ADMIN_BOOTSTRAP_PASSWORD` to a unique password of 12–128 characters and leave all three modes set to `mock`. This simulates membership proofs, AI responses and receipts.

### Start the services

```bash
chmod 600 .env
docker compose up --build
```

Open [CyberShield](http://localhost:3000) once the services start. Run `docker compose ps` in another terminal to check their status. Use `docker compose down` to stop them. The database volume persists between runs.

### Prepare an analyst account

1. Choose **Join with your organization** and submit a sample application.
2. In a separate browser profile, sign in with the administrator credentials from `.env` (default username `admin`). Approve the application under **Consortium access**.
3. Copy the invitation link and temporary password from the approval screen. Local HTTP runs use manual invitations. Open the link in the analyst’s browser and change the temporary password.

**Judges using the supplied configuration** should now [set up Companion and verify a testnet report](#verify-a-testnet-report). For the mock demo, continue below.

### Submit a sample phishing report

1. Sign in as the analyst and open **Log event**.
2. Choose **Domain** and enter `preview-smoke.example`. Select **Phishing** as the threat category and **Healthcare** as the target sector.
3. Choose **Now** for the detection time, then click **Submit indicator**.
4. Wait for **Published** and open the report to inspect its simulated receipt.

If there are related observations, open the campaign graph to see what connects them. A single sample report may have no matches and may not trigger a warning. The receipt confirms that the report completed the workflow.

## Verify a testnet report

Use a separate environment with funded test wallets, a deployed Midnight contract and all three modes set to `live`. The [developer setup](#developer-setup) below cover provisioning. With an existing live configuration, Compose supplies the internal service URLs.

1. Follow the account steps above. Under **Log event**, download Companion and its setup file. If installers are unavailable, use the [desktop build guide](desktop/README.md).
2. Open Companion, load the setup file, complete the Docker check and trust the local app origin. Choose **Set up this device** on the website before submitting.
3. Submit the synthetic report. Allow time for proof generation and network confirmations. Follow the [backend](backend/README.md) stages below, then open the published receipt and compare its transaction ID with the Cardano Preprod explorer. Check the commitment and marker against the [issuance rules](contracts-cardano/README.md).

```text
RECEIVED → VALIDATED → PRIVACY_VERIFIED → CORRELATED → ANCHORED → PUBLISHED
```

## Repository structure

| Directory | Description | Docs |
|---|---|---|
| `contracts-midnight/` | Midnight Compact ZK smart contracts & SDK | [README](contracts-midnight/README.md) |
| `contracts-cardano/` | Cardano Aiken validator & Lucid off-chain relayer | [README](contracts-cardano/README.md) |
| `ai-engine/` | Python FastAPI evidence-first NetworkX correlator & trained GraphSAGE scorer (`:8000`) | [README](ai-engine/README.md), [Integration](ai-engine/INTEGRATION.md) |
| `backend/` | Express + SQLite + WebSocket API orchestrating proofs, AI, & Cardano (`:4000`) | [README](backend/README.md) |
| `frontend/` | Next.js + TailwindCSS SOC Dashboard & live threat graph (`:3000`) | [README](frontend/README.md) |
| `desktop/` | Companion app for device enrollment and local proof generation | [README](desktop/README.md) |
| `schemas/` | Stage-separated JSON Schemas (`ioc`, `submission`, `receipt`, `campaign`, `warning`) | [README](schemas/README.md) |
| `scripts/` | Toolchain installers, full monorepo setup, & unified dev runner | — |
| `wallets/` | Local testnet credential & faucet instructions (keys never committed) | [README](wallets/README.md) |

---

## Developer setup

### Install dependencies
Install Git, Node.js 22 with npm, and Python 3 with `venv`. For live testing, also install Docker and the [Midnight Compact CLI](https://docs.midnight.network/getting-started/installation) (**0.37.0**). Aiken is optional because the repo includes a compiled Cardano blueprint.

```bash
git clone https://github.com/CoinCeylon/zsh-uni-hack.git
cd zsh-uni-hack

# Required for the live Preview flow
compact update 0.37.0
compact compile --version

cp -n .env.example .env
chmod 600 .env
bash scripts/install_all.sh
```

Set a private `ADMIN_BOOTSTRAP_PASSWORD` of at least 12 characters in `.env`. Choose the default **Skip** option if the installer asks about PyTorch—the app uses the saved model for inference.

### Start the development services in mock mode
Keep `MIDNIGHT_MODE=mock`, `CARDANO_MODE=mock`, and `AI_ENGINE_MODE=mock` from [.env.example](.env.example). Run `bash scripts/start_dev.sh` and open [CyberShield](http://localhost:3000) (backend on `4000`).

### Configure Midnight Preview and Cardano Preprod without Compose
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

### Troubleshooting

- Reserve host port `6300` for Companion and `6302` for the backend proof server. Use `docker ps` to identify port conflicts.
- If the frontend port is occupied, run `FRONTEND_PORT=3001 docker compose up --build` and use the new origin in Companion.
- Keep the backend database, deployed Midnight contract and enrolled device profiles together. For an independent live environment, use a fresh database, contract and profile.

### Service URLs and installer settings

| Setting | What to put there |
|---|---|
| `MIDNIGHT_PROOF_SERVER_URL` | Backend proof server URL (`http://proof-server:6300` inside Compose, or `http://127.0.0.1:6302` locally). |
| `AI_ENGINE_URL` | Backend's AI service URL (`http://ai-engine:8000` inside Compose, or `http://127.0.0.1:8000` locally). |
| `CYBERSHIELD_PUBLIC_URL` and `INVITATION_MAIL_FROM` | HTTPS frontend URL and sender address for hosted invitation emails via sendmail. Leave both blank for manual invitations in local testing. |
| `CORS_ORIGIN` | Allowed frontend origins. Defaults to loopback origins for local/Compose testing. |
| `COMPANION_LINUX_X64_URL`, `COMPANION_WINDOWS_X64_URL`, `COMPANION_MACOS_ARM64_URL`, `COMPANION_MACOS_X64_URL` | Direct HTTPS download URLs for the four supported platforms (`v0.2.1` release assets). |
| `COMPANION_RELEASE_DIR` or `COMPANION_LINUX_APPIMAGE` | Optional absolute local path for serving installer files. The frontend also checks `desktop/release/` by default. |

---

## Run the tests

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

## Threat analysis and model evaluation

The engine normalizes indicators so that different forms of the same domain can be compared. For example, `http://Example.com/` becomes `example.com`. It checks sources including OpenPhish, Phishing.Database, Feodo Tracker, URLhaus and PhishTank, then records the evidence behind each connection.

The [saved GraphSAGE weights](ai-engine/models/graphsage_weights.npz) let the engine score graphs without PyTorch. Offline scores alone cannot predict the false alarm rate on new reports.

## Further reading
- [System Requirements](REQUIREMENTS.md)
- [Implementation Plan](cybershield_implementation_plan.md)
- [Shared Schemas](schemas/README.md)
- [AI Engine Guide](ai-engine/README.md) & [Integration Contract](ai-engine/INTEGRATION.md)
- [Wallets & Faucets](wallets/README.md)
