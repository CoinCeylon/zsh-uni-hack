# Cardano Settlement Layer (Track 2)

CyberShield Exchange records authenticated, privacy-safe threat commitments on Cardano **Preprod only**. This package is a server-side dependency of Track 4; it does not accept public IOC submissions or verify Midnight proofs itself.

## Architecture

1. Backend canonicalizes the indicator, verifies the Midnight proof and nullifier, and completes correlation.
2. The SDK validates a minimal input and prepares a domain-separated, salted commitment.
3. The relayer builds a signed mint transaction creating one independent script output with the inline datum and one authentication marker.
4. The SDK persists the signed transaction before submission, then checks historical transaction evidence. The backend advances to `ANCHORED` only after a receipt is returned.

The spending validator alone cannot authenticate output *creation*. The separate minting policy requires the known consortium relayer signature, exactly one marker named with the 32-byte commitment, no pre-existing policy tokens in the inputs, and a matching validated inline datum at the registry address. Script outputs without original issuance are not authentic records. The registry spending validator authorizes only the relayer and requires a valid datum. Spending an output does not remove its original transaction history.

There is no global registry UTxO, contributor identity, staking, reputation, raw IOC, unsalted IOC hash, proof artifact or member secret on chain. Cardano trusts the relayer to have verified Midnight; it does not verify Midnight proofs. The backend is responsible for global nullifier uniqueness and canonicalization. The policy is not a global uniqueness registry.

## Setup

- Aiken v1.1.24 and Aiken stdlib v2.2.0 (see `aiken.toml`).
- Node.js 20+ and npm, with network access for dependencies.
- Dedicated funded Preprod relayer wallet, public Koios Preprod access, and trusted relayer payment key hash. Never use mainnet or a personal wallet.

From the project root:

```bash
cd contracts-cardano
aiken --version
aiken fmt --check
aiken check
aiken build
cd offchain
npm install
npm run typecheck
npm test
npm run coverage
npm run build
```

For dependency-free checks of the pure TypeScript modules on Node.js 22.17+, run `npm run test:offline` and `npm run coverage:offline` inside `offchain/`. This does not check or execute the Lucid adapter; the full validation above is still required.

`aiken build` produces `contracts-cardano/plutus.json`; supply the resulting parsed blueprint to the SDK. The build does not deploy or submit a transaction. Initialize the lockfile with `npm install` and review it before committing; use `npm ci` after it is available. No credentials are bundled.

Configure the root `.env` privately (see `.env.example` and `wallets/README.md`):

```dotenv
CARDANO_NETWORK=Preprod
# Optional, leave blank for public Koios
KOIOS_API_TOKEN=
CARDANO_WALLET_MNEMONIC=<dedicated 24-word testnet mnemonic>
CARDANO_RELAYER_KEY_HASH=<56 hex characters, public payment verification key hash>
```

To derive only the public payment key hash from the local testnet wallet, after `npm install` run from `offchain/`:

```bash
node --env-file=../../.env --input-type=module -e 'import { Lucid, Koios, getAddressDetails } from "@lucid-evolution/lucid"; const lucid = await Lucid(new Koios("https://preprod.koios.rest/api/v1", process.env.KOIOS_API_TOKEN || undefined), "Preprod"); lucid.selectWallet.fromSeed(process.env.CARDANO_WALLET_MNEMONIC); const credential = getAddressDetails(await lucid.wallet().address()).paymentCredential; if (credential?.type !== "Key") throw Error("Expected payment key"); console.log(credential.hash);'
```

Use the resulting public hash for `CARDANO_RELAYER_KEY_HASH`. The explicit key hash pins the deployed registry identity; the SDK refuses a wallet whose payment credential does not match. A change of key or compiled script changes the registry address and policy ID. Use the same trusted blueprint and key hash across backend instances. Preserve previous deployment parameters for historical verification. Never share the mnemonic, salts, signed transaction CBOR or optional provider token in logs or public endpoints.

## For backend development (Person 4)

Read [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md) for the exact API, status handling, storage requirements, mock adapter and examples. The SDK is in `offchain/`, with no HTTP server. The public entry point is `@cybershield/cardano-settlement`.

## Validation status

**Track 2 acceptance passed on 2026-12-11.** Aiken formatting, compilation and all 27 contract tests passed; TypeScript type checking, build and all 25 SDK tests passed, including the compiled-contract emulator integration test. The live Koios Preprod smoke test confirmed and verified two independent synthetic commitments using the actual compiled blueprint. Both records are persisted and the pending slot is clear.

| Synthetic smoke submission | Confirmed Preprod transaction |
|---|---|
| `cybershield-synthetic-smoke-1` | [ae3aca66…](https://preprod.cardanoscan.io/transaction/ae3aca6610e2d20a3da12f9a5f006f2dc48944c00ecca8b00a58bdd25a9deaca) |
| `cybershield-synthetic-smoke-2` | [56063327…](https://preprod.cardanoscan.io/transaction/5606332753eb90f70b5f466046758e6205b36068b0dec7a2017d169ecf676c7a) |

These are testnet-only smoke-test receipts, not real threat intelligence. The backend's durable database adapter and end-to-end orchestration remain the responsibility of Track 4.

## Reproducible acceptance check

From the repository root run `./contracts-cardano/scripts/verify.sh`. This compiles/tests Aiken and installs/builds/tests the SDK from its lockfile. To additionally submit **two synthetic testnet-only commitments**, run `./contracts-cardano/scripts/verify.sh --smoke` after configuring a funded dedicated Preprod wallet. No real threat data is submitted. The smoke command can also be run from `offchain/` with `npm run smoke:preprod` once the Aiken blueprint exists.

The smoke test stores its private pending records under the ignored `secrets/cardano-smoke/` directory with mode 0600. Repeat the same command if confirmation times out; it reuses the signed transaction rather than creating a duplicate. Keep this state and do not delete it to retry. Never reuse it with a different wallet or contract blueprint without reconciling the previous deployment. If the process crashes while holding the `.lock` file, establish that no smoke process is running before reconciling the transaction and removing the stale lock. The file adapter is for a single-host smoke test, not a substitute for the backend's durable database adapter. No mnemonic, salt or signed bytes are printed.

The Aiken contract test-only module is located in `validators/contract_tests.ak` to permit qualified imports of both validator handlers. The full SDK test suite includes a Lucid emulator integration test using the generated `plutus.json` and the same transaction builder as the Koios transport, so run `aiken build` before `npm test`.

If the live smoke test cannot build a transaction, run `npm run wallet:check` inside `offchain/`. It reports only public wallet details, UTxO counts and testnet balances; it never prints the mnemonic or token.
