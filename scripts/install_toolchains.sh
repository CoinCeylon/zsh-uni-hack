#!/usr/bin/env bash
set -e

echo "========================================="
echo " CyberShield - Blockchain Toolchain Setup"
echo "========================================="

# 1. Install Aiken (Cardano Smart Contracts)
if command -v aiken >/dev/null 2>&1; then
  echo "[OK] Aiken already installed: $(aiken --version)"
else
  echo "[INFO] Installing Aiken via aikup..."
  curl --proto '=https' --tlsv1.2 -LsSf https://install.aiken-lang.org | sh
  export PATH="$HOME/.aiken/bin:$PATH"
  aikup
  echo "[OK] Aiken installed: $(aiken --version)"
  echo "     Add to your shell profile: export PATH=\"\$HOME/.aiken/bin:\$PATH\""
fi

# 2. Setup Midnight Proof Server (Docker) & Compact CLI check
if command -v docker >/dev/null 2>&1; then
  echo "[INFO] Pulling Midnight Proof Server Docker image..."
  docker pull midnightnetwork/proof-server:latest || echo "[WARN] Could not pull midnightnetwork/proof-server:latest (check Docker login/network)."
else
  echo "[WARN] Docker not found. Install Docker to run the Midnight Proof Server."
fi

if command -v compact >/dev/null 2>&1; then
  echo "[OK] Compact compiler already installed: $(compact --version)"
else
  echo "[INFO] Installing Midnight Compact CLI..."
  curl --proto '=https' --tlsv1.2 -LsSf https://github.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh
  export PATH="$HOME/.compact/bin:$HOME/.local/bin:$PATH"
  compact update
  echo "[OK] Compact installed: $(compact --version)"
  echo "     Add to your shell profile: export PATH=\"\$HOME/.compact/bin:\$HOME/.local/bin:\$PATH\""
fi

echo ""
echo "Done! Run ./scripts/setup_and_check.sh to verify your environment."
