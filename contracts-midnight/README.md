# Midnight Privacy Layer (`/contracts-midnight`)

**Owner:** Person 1

## Responsibilities
- Implement Compact ZK smart contract (`submitThreatProof`) on Midnight testnet.
- Maintain authorized organization membership Merkle tree.
- Expose proof generation & verification helper for the Backend.

## Setup Checklist (Person 1)
1. **Install Compact CLI (`compact` / `compactc`):**
   ```bash
   ./scripts/install_toolchains.sh
   export PATH="$HOME/.compact/bin:$HOME/.local/bin:$PATH"
   compact --version
   ```
2. **Start Midnight Proof Server:**
   ```bash
   docker run -p 6300:6300 midnightnetwork/proof-server:latest
   ```
3. **Provision & Fund Midnight Wallet (`tDUST`):**
   - Follow the Midnight Testnet Wallet instructions in [`../wallets/README.md`](../wallets/README.md) and set `MIDNIGHT_WALLET_SEED` in the root `.env`.
