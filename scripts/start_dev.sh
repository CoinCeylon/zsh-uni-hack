#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

WITH_AI=false
for arg in "$@"; do
  case "$arg" in
    --with-ai) WITH_AI=true ;;
    *)
      echo "Usage: $0 [--with-ai]"
      exit 1
      ;;
  esac
done

# Load root .env if present
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

BACKEND_PORT="${PORT:-4000}"
AI_MODE="${AI_ENGINE_MODE:-mock}"
if [ "$AI_MODE" = "live" ]; then
  WITH_AI=true
fi

PIDS=()

cleanup() {
  echo ""
  echo "Shutting down CyberShield Exchange services..."
  for pid in "${PIDS[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      pkill -P "$pid" 2>/dev/null || true
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
  echo "All services stopped."
}

trap cleanup EXIT INT TERM

if [ "${MIDNIGHT_MODE:-mock}" = "live" ]; then
  PROOF_URL="${MIDNIGHT_PROOF_SERVER_URL:-http://127.0.0.1:6300}"
  if ! node -e "fetch('${PROOF_URL}').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "[WARN]  Midnight Proof Server not reachable at ${PROOF_URL}."
    echo "        Start it in another terminal if needed:"
    echo "        docker run --rm -p 6300:6300 midnightnetwork/proof-server:latest"
  else
    echo "[OK]    Midnight Proof Server reachable at ${PROOF_URL}."
  fi

  PROVER_ORIGIN="${MEMBER_PROVER_ORIGIN:-http://localhost:3000}"
  if node --input-type=module -e '
    try {
      const response = await fetch("http://127.0.0.1:6301/enrollment", {
        method: "OPTIONS",
        headers: { Origin: process.argv[1], "Access-Control-Request-Method": "POST" },
        signal: AbortSignal.timeout(1000),
      });
      process.exitCode = response.status === 204 &&
        response.headers.get("access-control-allow-origin") === process.argv[1] ? 0 : 1;
    } catch {
      process.exitCode = 1;
    }
  ' "$PROVER_ORIGIN"; then
    echo "[OK]    Midnight member prover is already running at 127.0.0.1:6301."
  else
    echo "[START] Midnight member prover on 127.0.0.1:6301 ..."
    MEMBER_PROVER_PORT=6301 npm run member-prover --prefix backend &
    PIDS+=("$!")
  fi
fi

if [ "$WITH_AI" = true ]; then
  if [ ! -x "ai-engine/.venv/bin/uvicorn" ]; then
    echo "[ERROR] ai-engine/.venv/bin/uvicorn not found. Run ./scripts/install_all.sh first."
    exit 1
  fi
  echo "[START] AI Engine on http://localhost:8000 ..."
  (cd ai-engine && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000) &
  PIDS+=("$!")
fi

echo "[START] Backend on http://localhost:${BACKEND_PORT} (MIDNIGHT=${MIDNIGHT_MODE:-mock}, CARDANO=${CARDANO_MODE:-mock}, AI=${AI_MODE})..."
CORS_ORIGIN="${CORS_ORIGIN:-http://localhost:3000,http://127.0.0.1:3000}" npm run dev --prefix backend &
PIDS+=("$!")

# Wait briefly for Backend port to accept connections before launching Frontend
echo "[WAIT]  Waiting for Backend on port ${BACKEND_PORT}..."
for _ in $(seq 1 30); do
  if node -e "fetch('http://127.0.0.1:${BACKEND_PORT}/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "[OK]    Backend is ready."
    break
  fi
  sleep 0.5
done

echo "[START] Frontend on http://localhost:3000 ..."
PORT=3000 BACKEND_URL="http://127.0.0.1:${BACKEND_PORT}" npm run dev --prefix frontend &
PIDS+=("$!")

echo ""
echo "========================================="
echo " CyberShield Exchange Dev Stack Running  "
echo "  Frontend:  http://localhost:3000       "
echo "  Backend:   http://localhost:${BACKEND_PORT}"
if [ "$WITH_AI" = true ]; then
  echo "  AI Engine: http://localhost:8000       "
fi
echo " Press Ctrl+C to stop all services.      "
echo "========================================="

wait
