import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileAnchorStore } from '../src/file-anchor-store.js';
import { createCardanoClient, type AnchorTransport } from '../src/anchor.js';
const input = {submissionId:'smoke',iocHash:'a'.repeat(64),zkNullifier:'b'.repeat(64),category:'phishing' as const,timestamp:'2026-12-11T10:00:00Z'};
test('pending signed bytes survive process restart; confirmed records remain available', async () => {
  const dir = await mkdtemp(join(tmpdir(),'cs-anchor-'));
  try {
    let builds=0, submits=0, confirmed=false;
    const transport:AnchorTransport={
      async build(){builds++;return {txHash:'c'.repeat(64),cbor:'aabb'};},
      async submit(){submits++;},
      async inspect(){return confirmed?{status:'confirmed',anchoredAt:'2026-12-11T10:01:00Z'}:{status:'pending'};},
      async health(){return true;},
    };
    const file=join(dir,'state.json');
    const first=new FileAnchorStore(file);
    await assert.rejects(createCardanoClient(transport,first).anchorCommitmentOnCardano(input),/pending/i);
    const second=new FileAnchorStore(file);
    assert.equal(await second.pendingSubmissionId(),input.submissionId);
    assert.equal((await second.get(input.submissionId))?.signed.cbor,'aabb');
    assert.equal((await stat(file)).mode & 0o777,0o600);
    await assert.rejects(createCardanoClient(transport,second).anchorCommitmentOnCardano({...input,submissionId:'other'}),/pending/i);
    confirmed=true;
    const receipt=await createCardanoClient(transport,second).anchorCommitmentOnCardano(input);
    assert.equal(receipt.txHash,'c'.repeat(64));
    assert.equal(await second.pendingSubmissionId(),undefined);
    assert.equal(builds,1);assert.equal(submits,1);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test('exclusive lock rejects concurrent process and is released on errors',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'cs-lock-'));
  try{
    const a=new FileAnchorStore(join(dir,'state.json')),b=new FileAnchorStore(join(dir,'state.json'));
    await a.exclusive(async()=>{await assert.rejects(b.exclusive(async()=>{}),/locked/i);});
    await assert.rejects(a.exclusive(async()=>{throw Error('expected');}),/expected/);
    await b.exclusive(async()=>{});
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('tampered persisted commitment fails closed before broadcasting',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'cs-corrupt-'));
  try{
    const {readFile,writeFile}=await import('node:fs/promises');
    const file=join(dir,'state.json'),store=new FileAnchorStore(file);
    let submissions=0;
    const transport:AnchorTransport={async build(){return {txHash:'c'.repeat(64),cbor:'aabb'};},async submit(){submissions++;},async inspect(){return {status:'pending'};},async health(){return true;}};
    const client=createCardanoClient(transport,store);
    await assert.rejects(client.anchorCommitmentOnCardano(input),/pending/i);
    const state=JSON.parse(await readFile(file,'utf8'));
    state.records[0].commitment.category='malware';
    await writeFile(file,JSON.stringify(state));
    await assert.rejects(client.anchorCommitmentOnCardano(input),/integrity|inconsistent/i);
    assert.equal(submissions,1);
  }finally{await rm(dir,{recursive:true,force:true});}
});
