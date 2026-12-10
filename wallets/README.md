# Wallets & Testnet Credentials (`/wallets`)

Store local **Cardano Preprod** and **Midnight Testnet** wallet keyfiles here during development.

> **Security Note:** Never commit private keys, mnemonics, `.skey`/`.seed` files, or `.env` to Git. Keep them local only.

---

## Setup Guide by Track Owner

### 1. Cardano Preprod Wallet & Blockfrost Key (**Person 2** & **Person 4**)
1. **Create a Preprod Wallet:**
   - Install **Lace** or **Eternl** (or generate keys via Lucid/CLI), switch the network to **Cardano Preprod**, and save the 24-word mnemonic.
2. **Fund with Free `tADA`:**
   - Copy your Preprod `addr_test1...` address and request test ADA from the Cardano Faucet: https://docs.cardano.org/cardano-testnets/tools/faucet/
3. **Get a Blockfrost Preprod API Key:**
   - Sign up at https://blockfrost.io → **Create Project** → select **Cardano Preprod**.
4. **Add to root `.env`:**
   ```env
   CARDANO_NETWORK=Preprod
   BLOCKFROST_PROJECT_ID=preprod_your_key_here
   CARDANO_WALLET_MNEMONIC="word1 word2 ... word24"
   ```

### 2. Midnight Testnet Wallet & Proof Server (**Person 1** & **Person 4**)
1. **Create a Midnight Testnet Wallet:**
   - Set up the **Midnight Lace Wallet** (or Midnight SDK wallet) on **Testnet** and copy your wallet seed.
2. **Fund with Free `tDUST`:**
   - Claim test `tDUST` from the Midnight Testnet Faucet so your wallet can pay for ZK proof transactions.
3. **Run Local Proof Server:**
   ```bash
   docker run -p 6300:6300 midnightnetwork/proof-server:latest
   ```
4. **Add to root `.env`:**
   ```env
   MIDNIGHT_NETWORK=testnet
   MIDNIGHT_PROOF_SERVER_URL=http://localhost:6300
   MIDNIGHT_WALLET_SEED=your_midnight_seed_here
   ```
