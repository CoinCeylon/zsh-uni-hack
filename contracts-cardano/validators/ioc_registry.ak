use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/transaction.{OutputReference, Transaction}
use cybershield/types.{CommitmentDatum}
use cybershield/validation

/// Independent commitment UTxOs can be spent only by the consortium relayer.
/// Spending does not erase the original historical transaction.
validator ioc_registry(relayer: VerificationKeyHash) {
  spend(
    datum: Option<CommitmentDatum>,
    _redeemer: Void,
    _ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(commitment) = datum
    and {
      list.has(tx.extra_signatories, relayer),
      validation.valid_commitment(commitment),
    }
  }

  else(_) {
    fail
  }
}
