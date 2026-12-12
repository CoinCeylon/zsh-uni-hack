use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, Transaction}
use cybershield/types.{CommitmentDatum}
use cybershield/validation

/// A spending validator alone cannot enforce creation of authentic outputs.
/// Minting a marker under this policy proves that the relayer authorized
/// an anchor with a matching inline datum at the exact registry address.
validator commitment_policy(
  registry_hash: ScriptHash,
  relayer: VerificationKeyHash,
) {
  mint(_redeemer: Void, policy_id: PolicyId, tx: Transaction) {
    expect list.has(tx.extra_signatories, relayer)

    // Exactly one marker is minted per anchor, named by its commitment.
    // Burning and other asset quantities are deliberately unsupported.
    expect [Pair(name, quantity)] = tx.mint
      |> assets.tokens(policy_id)
      |> dict.to_pairs()
    expect quantity == 1

    // Keep anchoring independent of existing registry UTxOs and reject
    // circulating marker inputs rather than treating transfers as anchors.
    expect
      !list.any(
        tx.inputs,
        fn(input) { list.has(assets.policies(input.output.value), policy_id) },
      )

    // Only one output may contain assets under this policy.
    expect [output] = list.filter(
      tx.outputs,
      fn(candidate) { list.has(assets.policies(candidate.value), policy_id) },
    )
    expect InlineDatum(raw_datum) = output.datum
    expect datum: CommitmentDatum = raw_datum

    and {
      output.address == address.from_script(registry_hash),
      assets.quantity_of(output.value, policy_id, name) == 1,
      datum.ioc_commitment == name,
      validation.valid_commitment(datum),
    }
  }

  else(_) {
    fail
  }
}
