#!/usr/bin/env bash
set -e

echo "========================================="
echo " CyberShield Exchange - Setup & Checker  "
echo "========================================="

MISSING=0

check_cmd() {
  local cmd=$1
  local name=$2
  local required=$3
  if command -v "$cmd" >/dev/null 2>&1; then
    local ver
    ver=$($cmd --version 2>&1 | head -n 1)
    echo "[OK]      $name ($ver)"
  else
    if [ "$required" = "true" ]; then
      echo "[MISSING] $name is required but not installed."
      MISSING=$((MISSING + 1))
    else
      echo "[WARN]    $name not found (optional/track-specific)."
    fi
  fi
}

echo ""
echo "1. Checking Core & Blockchain Tools..."
check_cmd git "Git" true
check_cmd node "Node.js" true
check_cmd npm "npm" true
check_cmd python3 "Python 3" true
check_cmd docker "Docker" false
check_cmd aiken "Aiken (Cardano)" false
check_cmd compact "Compact (Midnight)" false

echo ""
echo "2. Initializing Monorepo Directories..."
mkdir -p contracts-midnight contracts-cardano ai-engine backend frontend schemas scripts wallets
echo "[OK]      Monorepo directories verified."

echo ""
echo "3. Checking Environment Configuration..."
if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "[OK]      Created .env from .env.example (update with your testnet keys)."
else
  echo "[OK]      .env already exists."
fi

echo ""
echo "4. Setting up Python Virtual Environment for AI Engine..."
if command -v python3 >/dev/null 2>&1; then
  if [ ! -d "ai-engine/.venv" ]; then
    python3 -m venv ai-engine/.venv
    echo "[OK]      Created Python venv at ai-engine/.venv"
  else
    echo "[OK]      Python venv already exists at ai-engine/.venv"
  fi
fi

echo ""
echo "========================================="
if [ "$MISSING" -gt 0 ]; then
  echo " Result: $MISSING required tool(s) missing. Please install them."
  exit 1
else
  echo " Result: All core requirements satisfied!"
  exit 0
fi
