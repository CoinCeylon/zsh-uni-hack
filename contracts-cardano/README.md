# Cardano Settlement Layer (`/contracts-cardano`)

**Owner:** Person 2

## Responsibilities
- Implement Aiken validator (`ioc_registry.ak`) on Cardano Preprod testnet.
- Anchor IOC hashes, timestamps, ZK proof receipts, and contributor reputation state.
- Provide Lucid/Mesh off-chain transaction builder for the Backend.

## Setup Checklist (Person 2)
1. **Verify Aiken Compiler:**
   ```bash
   source $HOME/.aiken/bin/env
   aiken --version
   ```
2. **Provision & Fund Cardano Preprod Wallet (`tADA`) + Blockfrost Key:**
   - Follow the Cardano Preprod instructions in [`../wallets/README.md`](../wallets/README.md) to set `CARDANO_WALLET_MNEMONIC` and `BLOCKFROST_PROJECT_ID` in the root `.env`.
