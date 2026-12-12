#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "========================================="
echo " CyberShield Exchange - Install All      "
echo "========================================="

# 1. Core checks & AI Engine Python dependencies
./scripts/setup_and_check.sh

# 2. Cardano Settlement Off-chain (must build before Backend links it)
echo ""
echo "5. Installing & Building Cardano Off-chain (contracts-cardano/offchain)..."
if command -v aiken >/dev/null 2>&1; then
  (cd contracts-cardano && aiken build)
else
  echo "[WARN]    aiken not found in PATH; skipping aiken build (using existing plutus.json if present)."
fi
npm install --prefix contracts-cardano/offchain
npm run build --prefix contracts-cardano/offchain
echo "[OK]      Cardano off-chain built."

# 3. Midnight Privacy Layer
echo ""
echo "6. Installing & Building Midnight Contract + SDK (contracts-midnight)..."
npm install --prefix contracts-midnight
if command -v compact >/dev/null 2>&1; then
  npm run compile --prefix contracts-midnight
  npm run build --prefix contracts-midnight
  echo "[OK]      Midnight contract compiled and SDK built."
else
  if [ -d "contracts-midnight/managed/cybershield/contract" ]; then
    npm run build --prefix contracts-midnight
    echo "[OK]      Midnight SDK built using pre-compiled managed contract."
  else
    echo "[WARN]    compact CLI not found and managed/cybershield/contract missing; skipping Midnight compile/build (MockMidnightVerifier still works)."
  fi
fi

# 4. Backend Orchestrator (re-links local @cybershield/cardano-settlement dist)
echo ""
echo "7. Installing & Building Backend (backend)..."
npm install --prefix backend
rm -rf backend/node_modules/@cybershield/cardano-settlement
mkdir -p backend/node_modules/@cybershield
ln -s ../../../contracts-cardano/offchain backend/node_modules/@cybershield/cardano-settlement
npm run build --prefix backend
echo "[OK]      Backend installed, linked, and built."

# 5. Frontend SOC Dashboard
echo ""
echo "8. Installing Frontend Dependencies (frontend)..."
npm install --prefix frontend
echo "[OK]      Frontend installed."

echo ""
echo "========================================="
echo " All modules installed successfully!     "
echo " Start dev servers: ./scripts/start_dev.sh"
echo "========================================="
