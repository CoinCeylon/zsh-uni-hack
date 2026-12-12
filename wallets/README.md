# Wallets & Testnet Credentials (`/wallets`)

Store local **Cardano Preprod** and **Midnight Testnet** wallet keyfiles here during development.

> **Security Note:** Never commit private keys, mnemonics, `.skey`/`.seed` files, or `.env` to Git. Keep them local only.

---

## Setup Guide by Track Owner

### 1. Cardano Preprod Wallet & Koios (**Person 2** & **Person 4**)
1. **Create a Preprod Wallet:**
   - Install **Lace** or **Eternl** (or generate keys via Lucid/CLI), switch the network to **Cardano Preprod**, and save the 24-word mnemonic.
2. **Fund with Free `tADA`:**
   - Copy your Preprod `addr_test1...` address and request test ADA from the Cardano Faucet: https://docs.cardano.org/cardano-testnets/tools/faucet/
3. **Use the public Koios Preprod API:**
   - No registration or API key required for basic access. Derive the public relayer key hash using the command in `contracts-cardano/README.md`.
4. **Add to root `.env`:**
   ```env
   CARDANO_NETWORK=Preprod
   KOIOS_API_TOKEN=
   CARDANO_RELAYER_KEY_HASH=your_public_payment_key_hash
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
