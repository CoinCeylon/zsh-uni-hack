FROM node:22-bookworm-slim

WORKDIR /app

ENV PATH="/root/.compact/bin:/root/.local/bin:${PATH}"

# Install Compact compiler for contracts-midnight build
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
    && rm -rf /var/lib/apt/lists/* \
    && curl --proto '=https' --tlsv1.2 -LsSf https://github.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh \
    && compact update 0.37.0

# 1. Shared schemas
COPY schemas ./schemas

# 2. Cardano settlement off-chain
COPY contracts-cardano ./contracts-cardano
RUN npm ci --prefix contracts-cardano/offchain \
    && npm run build --prefix contracts-cardano/offchain

# 3. Midnight contract & SDK
COPY contracts-midnight ./contracts-midnight
RUN npm ci --prefix contracts-midnight \
    && npm run compile --prefix contracts-midnight \
    && npm run build --prefix contracts-midnight

# 4. Backend orchestrator
COPY backend ./backend
RUN npm install --prefix backend \
    && rm -rf backend/node_modules/@cybershield/cardano-settlement \
    && mkdir -p backend/node_modules/@cybershield \
    && ln -s ../../../contracts-cardano/offchain backend/node_modules/@cybershield/cardano-settlement \
    && npm run build --prefix backend \
    && mkdir -p /app/backend/data

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "backend/dist/server.js"]
