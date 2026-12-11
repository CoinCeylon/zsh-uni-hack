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
echo "4. Setting up Python Virtual Environment & Dependencies for AI Engine..."
if command -v python3 >/dev/null 2>&1; then
  if [ ! -d "ai-engine/.venv" ]; then
    python3 -m venv ai-engine/.venv
    echo "[OK]      Created Python venv at ai-engine/.venv"
  else
    echo "[OK]      Python venv already exists at ai-engine/.venv"
  fi
  if [ -f "ai-engine/requirements.txt" ]; then
    echo "[INFO]    Installing ai-engine/requirements.txt into ai-engine/.venv..."
    ai-engine/.venv/bin/pip install --upgrade pip -q
    ai-engine/.venv/bin/pip install -r ai-engine/requirements.txt
    echo "[OK]      AI Engine core dependencies installed."
  fi
  if [ -f "ai-engine/requirements-train.txt" ] && [ -t 0 ]; then
    echo "Optional PyTorch & PyTorch Geometric (only needed for --backend torch training, not inference):"
    echo "  1) Skip (default - lightweight NumPy trainer & saved .npz inference)"
    echo "  2) CPU-only PyTorch (~150 MB, no CUDA/NVIDIA packages)"
    echo "  3) Full GPU/CUDA PyTorch (~2.5 GB)"
    read -r -p "Select option [1/2/3] (default 1): " TORCH_CHOICE
    case "$TORCH_CHOICE" in
      2)
        echo "[INFO]    Installing CPU-only PyTorch + PyTorch Geometric..."
        (ai-engine/.venv/bin/pip install --index-url https://download.pytorch.org/whl/cpu "torch>=2.4.0" && \
         ai-engine/.venv/bin/pip install "torch-geometric>=2.6.0") || \
          echo "[WARN] CPU PyTorch install failed (e.g. Python 3.14+ lacks wheels); NumPy trainer & inference remain available."
        ;;
      3)
        echo "[INFO]    Installing Full GPU/CUDA PyTorch + PyTorch Geometric..."
        ai-engine/.venv/bin/pip install -r ai-engine/requirements-train.txt || \
          echo "[WARN] Full PyTorch install failed; NumPy trainer & inference remain available."
        ;;
      *)
        echo "[INFO]    Skipped PyTorch (inference & NumPy trainer use lightweight NumPy + saved .npz weights)."
        ;;
    esac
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
