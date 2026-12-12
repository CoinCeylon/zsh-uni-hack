/// Privacy-preserving anchor datum. This field order is the wire format used
/// by the off-chain SDK. Never add raw indicators or contributor identities.
pub type CommitmentDatum {
  ioc_commitment: ByteArray,
  category: ByteArray,
  time_window: Int,
  zk_nullifier: ByteArray,
}
