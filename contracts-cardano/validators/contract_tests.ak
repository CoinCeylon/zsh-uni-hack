use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address
use cardano/assets.{PolicyId, Value}
use cardano/transaction.{
  Datum, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use commitment_policy
use cybershield/types.{CommitmentDatum}
use ioc_registry

const relayer: VerificationKeyHash =
  #"11111111111111111111111111111111111111111111111111111111"

const unauthorized: VerificationKeyHash =
  #"22222222222222222222222222222222222222222222222222222222"

const registry_hash: ScriptHash =
  #"33333333333333333333333333333333333333333333333333333333"

const marker_policy: PolicyId =
  #"44444444444444444444444444444444444444444444444444444444"

const marker_name =
  #"5555555555555555555555555555555555555555555555555555555555555555"

const nullifier =
  #"6666666666666666666666666666666666666666666666666666666666666666"

const other_marker =
  #"7777777777777777777777777777777777777777777777777777777777777777"

fn valid_datum() -> CommitmentDatum {
  CommitmentDatum {
    ioc_commitment: marker_name,
    category: "phishing",
    time_window: 3600,
    zk_nullifier: nullifier,
  }
}

fn output_ref() -> OutputReference {
  OutputReference {
    transaction_id: transaction.placeholder.id,
    output_index: 0,
  }
}

fn registry_output(datum: Datum, value: Value) -> Output {
  Output {
    address: address.from_script(registry_hash),
    value,
    datum,
    reference_script: None,
  }
}

fn marker_value(quantity: Int) -> Value {
  assets.from_asset(marker_policy, marker_name, quantity)
}

fn valid_output() -> Output {
  registry_output(
    InlineDatum(valid_datum()),
    assets.merge(assets.from_lovelace(2_000_000), marker_value(1)),
  )
}

fn mint_transaction(datum: CommitmentDatum) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    mint: marker_value(1),
    extra_signatories: [relayer],
    outputs: [registry_output(InlineDatum(datum), marker_value(1))],
  }
}

fn submit(tx: Transaction) -> Bool {
  commitment_policy.commitment_policy.mint(
    registry_hash,
    relayer,
    Void,
    marker_policy,
    tx,
  )
}

fn spend(datum: Option<CommitmentDatum>, signer: VerificationKeyHash) -> Bool {
  ioc_registry.ioc_registry.spend(
    relayer,
    datum,
    Void,
    output_ref(),
    Transaction { ..transaction.placeholder, extra_signatories: [signer] },
  )
}

test accepts_authenticated_anchor() {
  submit(mint_transaction(valid_datum()))
}

test accepts_independent_anchor_without_registry_input() {
  let next = CommitmentDatum { ..valid_datum(), ioc_commitment: other_marker }
  let tx = Transaction {
    ..transaction.placeholder,
    mint: assets.from_asset(marker_policy, other_marker, 1),
    outputs: [
      registry_output(
        InlineDatum(next),
        assets.from_asset(marker_policy, other_marker, 1),
      ),
    ],
    extra_signatories: [relayer],
  }
  submit(tx)
}

test rejects_unauthorized_anchor() fail {
  let tx = mint_transaction(valid_datum())
  submit(Transaction { ..tx, extra_signatories: [unauthorized] })
}

test rejects_invalid_commitment_length() fail {
  let datum = CommitmentDatum { ..valid_datum(), ioc_commitment: #"00" }
  let short_value = assets.from_asset(marker_policy, #"00", 1)
  let tx = Transaction {
    ..mint_transaction(datum),
    mint: short_value,
    outputs: [registry_output(InlineDatum(datum), short_value)],
  }
  submit(tx)
}

test rejects_invalid_nullifier_length() fail {
  submit(
    mint_transaction(CommitmentDatum { ..valid_datum(), zk_nullifier: #"00" }),
  )
}

test rejects_unknown_category() fail {
  submit(
    mint_transaction(CommitmentDatum { ..valid_datum(), category: "unknown" }),
  )
}

test rejects_zero_time_window() fail {
  submit(mint_transaction(CommitmentDatum { ..valid_datum(), time_window: 0 }))
}

test rejects_negative_time_window() fail {
  submit(
    mint_transaction(CommitmentDatum { ..valid_datum(), time_window: -3600 }),
  )
}

test rejects_unaligned_time_window() fail {
  submit(
    mint_transaction(CommitmentDatum { ..valid_datum(), time_window: 3601 }),
  )
}

test rejects_marker_not_matching_datum() fail {
  submit(
    mint_transaction(
      CommitmentDatum { ..valid_datum(), ioc_commitment: other_marker },
    ),
  )
}

test rejects_more_than_one_marker() fail {
  let tx = mint_transaction(valid_datum())
  submit(Transaction { ..tx, mint: marker_value(2) })
}

test rejects_multiple_asset_names() fail {
  let tx = mint_transaction(valid_datum())
  submit(
    Transaction {
      ..tx,
      mint: assets.add(tx.mint, marker_policy, other_marker, 1),
    },
  )
}

test rejects_burn_as_anchor() fail {
  let tx = mint_transaction(valid_datum())
  submit(Transaction { ..tx, mint: marker_value(-1) })
}

test rejects_wrong_output_address() fail {
  let tx = mint_transaction(valid_datum())
  let output = Output {
    ..valid_output(),
    address: address.from_verification_key(relayer),
  }
  submit(Transaction { ..tx, outputs: [output] })
}

test rejects_missing_inline_datum() fail {
  let tx = mint_transaction(valid_datum())
  submit(
    Transaction { ..tx, outputs: [registry_output(NoDatum, marker_value(1))] },
  )
}

test rejects_marker_missing_from_output() fail {
  let tx = mint_transaction(valid_datum())
  submit(
    Transaction {
      ..tx,
      outputs: [
        registry_output(
          InlineDatum(valid_datum()),
          assets.from_lovelace(2_000_000),
        ),
      ],
    },
  )
}

test rejects_multiple_marker_outputs() fail {
  let tx = mint_transaction(valid_datum())
  submit(Transaction { ..tx, outputs: [valid_output(), valid_output()] })
}

test rejects_recycling_marker_input() fail {
  let tx = mint_transaction(valid_datum())
  let input = Input { output_reference: output_ref(), output: valid_output() }
  submit(Transaction { ..tx, inputs: [input] })
}

test accepts_authorized_spend() {
  spend(Some(valid_datum()), relayer)
}

test rejects_unauthorized_spend() fail {
  spend(Some(valid_datum()), unauthorized)
}

test rejects_missing_datum_on_spend() fail {
  spend(None, relayer)
}

test rejects_malformed_commitment_on_spend() fail {
  spend(
    Some(CommitmentDatum { ..valid_datum(), ioc_commitment: #"00" }),
    relayer,
  )
}

test accepts_unrelated_change_output() {
  let tx = mint_transaction(valid_datum())
  let change = Output {
    address: address.from_verification_key(relayer),
    value: assets.from_lovelace(5_000_000),
    datum: NoDatum,
    reference_script: None,
  }
  submit(Transaction { ..tx, outputs: [valid_output(), change] })
}

test rejects_reference_to_different_stake_credential() fail {
  let tx = mint_transaction(valid_datum())
  let altered = Output {
    ..valid_output(),
    address: address.with_delegation_key(
      address.from_script(registry_hash),
      unauthorized,
    ),
  }
  submit(Transaction { ..tx, outputs: [altered] })
}

test rejects_malformed_inline_datum() fail {
  let tx = mint_transaction(valid_datum())
  let malformed: Data = 42
  submit(
    Transaction {
      ..tx,
      outputs: [registry_output(InlineDatum(malformed), marker_value(1))],
    },
  )
}

test rejects_transfer_without_mint() fail {
  let tx = mint_transaction(valid_datum())
  submit(Transaction { ..tx, mint: assets.zero })
}

test rejects_multiple_markers_in_output() fail {
  let tx = mint_transaction(valid_datum())
  submit(
    Transaction {
      ..tx,
      outputs: [registry_output(InlineDatum(valid_datum()), marker_value(2))],
    },
  )
}
