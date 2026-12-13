# Wallets & Testnet Credentials (`/wallets`)

Store local **Cardano Preprod** and **Midnight Preview** wallet keyfiles here during development.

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

### 2. Midnight Preview wallet and proof server

1. Create a dedicated **Preview** wallet with a mnemonic you can supply to the
   backend. Claim tNIGHT from the [official Preview
   faucet](https://midnight-tmnight-preview.nethermind.dev/) and register the
   wallet for DUST generation. The relayer needs spendable DUST for contract
   deployment, membership updates, and sponsored report transactions.
   [Midnight wallet funding guide](https://docs.midnight.network/guides/acquire-tokens)
2. Start the backend's Midnight proof server on loopback port `6302`. Companion
   uses its own Docker container on `6300` on the analyst workstation.
3. Set `MIDNIGHT_NETWORK=preview`, `MIDNIGHT_WALLET_SEED`, and
   `MIDNIGHT_PROOF_SERVER_URL=http://127.0.0.1:6302` in the root `.env`.
   Follow the [live setup](../README.md#run-the-full-live-testnet-flow) to
   generate the private admin and state credentials, deploy the contract,
   and fill in the address returned by deployment.
