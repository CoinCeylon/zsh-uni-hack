import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { Emulator, Lucid, generateEmulatorAccount, getAddressDetails } from '@lucid-evolution/lucid';
import { createAnchorBuilder } from '../src/anchor-builder.js';
import { prepareCommitment } from '../src/commitment.js';
import { inspectKoiosEvidence } from '../src/koios-inspection.js';

test('compiled Aiken mint policy accepts two independent signed anchors in the emulator', async () => {
  const blueprint:unknown = JSON.parse(await readFile(new URL('../../plutus.json',import.meta.url),'utf8'));
  const account=generateEmulatorAccount({lovelace:100_000_000n});
  const emulator=new Emulator([account,{...account,assets:{lovelace:100_000_000n}}]);
  const lucid=await Lucid(emulator,'Custom');
  lucid.selectWallet.fromSeed(account.seedPhrase);
  const address=await lucid.wallet().address();
  const relayer=getAddressDetails(address).paymentCredential?.hash;
  assert.ok(relayer);
  const builder=createAnchorBuilder(blueprint,relayer,lucid,address);
  const hashes:string[]=[];
  for(const i of [1,2]){
    const commitment=prepareCommitment({submissionId:`emulator-${i}`,iocHash:String(i).repeat(64),zkNullifier:'b'.repeat(64),category:'other',timestamp:'2026-12-11T10:00:00Z'},'a'.repeat(64));
    const signed=await builder.build(commitment);
    assert.equal(await emulator.submitTx(signed.cbor),signed.txHash);
    emulator.awaitBlock();
    const historical=[{tx_hash:signed.txHash,tx_timestamp:1760000000,cbor:signed.cbor,valid_contract:true}];
    assert.equal(inspectKoiosEvidence(historical,signed.txHash,{asset:builder.policyId+commitment.iocCommitment,address:builder.registryAddress,matchesDatum:cbor=>builder.matchesDatum(cbor,commitment)}).status,'confirmed');
    hashes.push(signed.txHash);
  }
  assert.notEqual(hashes[0],hashes[1]);
  assert.equal((await emulator.getUtxos(builder.registryAddress)).length,2);
});

test('unfunded relayer reports an explicit testnet funding error', async () => {
  const blueprint:unknown = JSON.parse(await readFile(new URL('../../plutus.json',import.meta.url),'utf8'));
  const account=generateEmulatorAccount({lovelace:100_000_000n});
  const emulator=new Emulator([]);
  const lucid=await Lucid(emulator,'Custom');
  lucid.selectWallet.fromSeed(account.seedPhrase);
  const address=await lucid.wallet().address();
  const relayer=getAddressDetails(address).paymentCredential?.hash;
  assert.ok(relayer);
  const builder=createAnchorBuilder(blueprint,relayer,lucid,address);
  const commitment=prepareCommitment({submissionId:'unfunded',iocHash:'a'.repeat(64),zkNullifier:'b'.repeat(64),category:'other',timestamp:'2026-12-11T10:00:00Z'},'c'.repeat(64));
  await assert.rejects(builder.build(commitment),/no eligible relayer funding inputs/i);
});
