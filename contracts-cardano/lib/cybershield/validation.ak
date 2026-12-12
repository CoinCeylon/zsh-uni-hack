use aiken/builtin
use aiken/collection/list
use cybershield/types.{CommitmentDatum}

/// The bucket is Unix seconds at the start of a UTC hour, not milliseconds.
/// Keep the category list aligned with schemas/receipt.schema.json.
pub fn valid_commitment(datum: CommitmentDatum) -> Bool {
  and {
    builtin.length_of_bytearray(datum.ioc_commitment) == 32,
    builtin.length_of_bytearray(datum.zk_nullifier) == 32,
    datum.time_window > 0,
    datum.time_window % 3600 == 0,
    list.has(
      [
        "phishing", "malware", "c2", "ransomware", "credential_stuffing", "ddos",
        "other",
      ],
      datum.category,
    ),
  }
}
