import { describe, expect, it } from 'vitest';
import { computeReportBindingHex } from '../sdk/report-commitment.js';

describe('Midnight report binding', () => {
  it('binds the exact report commitment to the indicator hash', () => {
    const indicator = '10'.repeat(32);
    const report = '20'.repeat(32);
    const binding = computeReportBindingHex(indicator, report);
    expect(binding).toMatch(/^[a-f0-9]{64}$/);
    expect(computeReportBindingHex(indicator, report)).toBe(binding);
    expect(computeReportBindingHex('30'.repeat(32), report)).not.toBe(binding);
    expect(computeReportBindingHex(indicator, '30'.repeat(32))).not.toBe(binding);
  });

  it('rejects a malformed report commitment', () => {
    expect(() => computeReportBindingHex('10'.repeat(32), 'bad')).toThrow();
  });
});

import { createConstructorContext, createCircuitContext } from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger, type Witnesses } from '../managed/cybershield/contract/index.js';
import { bytesToHex, computeAdminCommitmentBytes, computeMemberLeafHex, ConsortiumMerkleTree, hexToBytes32 } from '../sdk/merkle.js';
import type { CyberShieldPrivateState } from '../sdk/types.js';

it('records the confirmed report binding and refuses reuse of its indicator nullifier', async () => {
  const memberSecret = '41'.repeat(32);
  const tree = new ConsortiumMerkleTree([computeMemberLeafHex(memberSecret)]);
  const path = tree.getMerkleProof(computeMemberLeafHex(memberSecret));
  const privateState: CyberShieldPrivateState = {
    adminSecret: hexToBytes32('42'.repeat(32)),
    memberSecret: hexToBytes32(memberSecret),
    merkleSiblings: path.siblings,
    merkleDirections: path.directions,
  };
  const witnesses: Witnesses<CyberShieldPrivateState> = {
    localAdminSecret: ({ privateState: state }) => [state, state.adminSecret],
    localMemberSecret: ({ privateState: state }) => [state, state.memberSecret],
    localMerkleSiblings: ({ privateState: state }) => [state, state.merkleSiblings],
    localMerkleDirections: ({ privateState: state }) => [state, state.merkleDirections],
  };
  const contract = new Contract(witnesses);
  const coinKey = '00'.repeat(32);
  const contractAddress = 'ab'.repeat(32);
  const initial = await contract.initialState(createConstructorContext(privateState, coinKey),
    computeAdminCommitmentBytes(privateState.adminSecret), tree.getRootBytes());
  const ioc = '43'.repeat(32);
  const commitment = '44'.repeat(32);
  const context = createCircuitContext({ circuitId: 'submitReport', contractAddress,
    coinPublicKeyOrZswapState: coinKey, contractState: initial.currentContractState, privateState });
  const accepted = await contract.circuits.submitReport(context, hexToBytes32(ioc), hexToBytes32(commitment));
  const state = accepted.context.queryContexts[contractAddress].state;
  expect(bytesToHex(ledger(state).reportBindings.lookup(accepted.result))).toBe(computeReportBindingHex(ioc, commitment));
  await expect(contract.circuits.submitReport(accepted.context, hexToBytes32(ioc), hexToBytes32('45'.repeat(32))))
    .rejects.toThrow(/Duplicate submission/);
});
