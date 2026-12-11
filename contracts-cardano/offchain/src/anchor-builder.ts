import { Lucid, Data, Constr, applyParamsToScript, validatorToAddress, validatorToScriptHash, mintingPolicyToId, type SpendingValidator, type MintingPolicy } from '@lucid-evolution/lucid';
import { CardanoError } from './errors.js';
import { readValidatorCode } from './config.js';
import { datumFields, decodeDatumFields } from './datum.js';
import type { PreparedCommitment } from './types.js';
import type { SignedAnchor } from './anchor.js';

function datumMatches(cbor: string, expected: PreparedCommitment): boolean {
  try {
    const data = Data.from(cbor);
    if (!(data instanceof Constr) || data.index !== 0) return false;
    const decoded = decodeDatumFields(data.fields);
    return decoded.iocCommitment === expected.iocCommitment && decoded.category === expected.category &&
      decoded.zkNullifier === expected.zkNullifier && decoded.timeWindowSeconds === expected.timeWindowSeconds;
  } catch { return false; }
}
/** Shared transaction builder for Preprod and isolated emulator tests. */
export function createAnchorBuilder(blueprint: unknown, relayerKeyHash: string, lucid: Awaited<ReturnType<typeof Lucid>>, address: string) {
  const registryCode = readValidatorCode(blueprint, 'ioc_registry.ioc_registry.spend', 1);
  const policyCode = readValidatorCode(blueprint, 'commitment_policy.commitment_policy.mint', 2);
  const registry: SpendingValidator = { type: 'PlutusV3', script: applyParamsToScript(registryCode, [relayerKeyHash]) };
  const registryAddress = validatorToAddress('Preprod', registry);
  const policy: MintingPolicy = { type: 'PlutusV3', script: applyParamsToScript(policyCode, [validatorToScriptHash(registry), relayerKeyHash]) };
  const policyId = mintingPolicyToId(policy);
  return { policyId, registryAddress, matchesDatum: datumMatches,
    async build(commitment: PreparedCommitment): Promise<SignedAnchor> {
      let stage: 'funding' | 'construction' | 'signing' = 'funding';
      try {
        const marker = policyId + commitment.iocCommitment;
        const assets = { [marker]: 1n };
        const datum = Data.to(new Constr(0, datumFields(commitment)));
        // Do not use marker-bearing UTxOs as relayer inputs or collateral.
        const cleanInputs = (await lucid.utxosAt(address)).filter(utxo =>
          !Object.keys(utxo.assets).some(unit => unit.startsWith(policyId)));
        if (cleanInputs.length === 0) throw new CardanoError('TRANSACTION', 'No eligible relayer funding inputs. Check the dedicated Preprod testnet wallet balance.', { retryable: true });
        stage = 'construction';
        lucid.overrideUTxOs(cleanInputs);
        const tx = await lucid.newTx().mintAssets(assets, Data.void())
          .attach.MintingPolicy(policy).pay.ToContract(registryAddress, { kind: 'inline', value: datum }, assets)
          .addSignerKey(relayerKeyHash).complete();
        stage = 'signing';
        const signed = await tx.sign.withWallet().complete();
        return { txHash: signed.toHash(), cbor: signed.toCBOR() };
      } catch (error) {
        if (error instanceof CardanoError) throw error;
        if (stage === 'funding') throw new CardanoError('PROVIDER', 'Unable to read Preprod wallet funding inputs from Koios', { retryable: true });
        if (stage === 'signing') throw new CardanoError('TRANSACTION', 'Unable to sign the Cardano anchor transaction');
        // Classify SDK failures without exposing raw provider responses, keys or signed bytes.
        const message = error instanceof Error ? error.message : '';
        if (/collateral/i.test(message)) throw new CardanoError('TRANSACTION', 'Insufficient eligible ADA-only collateral for the Preprod anchor', { retryable: true });
        if (/insufficient|not enough|balance|coin selection|utxo selection|lovelace/i.test(message))
          throw new CardanoError('TRANSACTION', 'Insufficient eligible testnet ADA to cover the commitment output and transaction fee', { retryable: true });
        if (/evaluate|evaluation|redeemer|script failure|plutus/i.test(message))
          throw new CardanoError('TRANSACTION', 'Cardano transaction script evaluation failed; check the compiled blueprint and provider', { retryable: true });
        throw new CardanoError('TRANSACTION', 'Cardano transaction construction failed during balancing or evaluation; run the wallet diagnostic', { retryable: true });
      }
      finally { lucid.clearUTxOOverride(); }
    },
  };
}
