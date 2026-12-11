import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createPreprodClient, CardanoError } from '../dist/index.js';
import { FileAnchorStore } from '../dist/file-anchor-store.js';

const blueprintPath=new URL('../../plutus.json',import.meta.url);
const statePath=fileURLToPath(new URL('../../../secrets/cardano-smoke/state.json',import.meta.url));
const digest=s=>createHash('sha256').update(s).digest('hex');
const inputs=[1,2].map(number=>({
  submissionId:`cybershield-synthetic-smoke-${number}`,
  iocHash:digest(`synthetic-test-indicator-${number}`),
  zkNullifier:digest(`synthetic-test-nullifier-${number}`),
  category:'other', timestamp:'2026-12-11T00:00:00Z',
}));
async function confirm(client,input) {
  try { return await client.anchorCommitmentOnCardano(input); }
  catch(error) {
    if (!(error instanceof CardanoError) || error.code!=='CONFIRMATION_TIMEOUT') throw error;
  }
  for(let attempt=0;attempt<24;attempt++) {
    await delay(5000);
    if((await client.getTransactionStatus(input.submissionId)).status==='confirmed')
      return client.anchorCommitmentOnCardano(input);
  }
  throw new CardanoError('CONFIRMATION_TIMEOUT','Still awaiting confirmation; rerun the same smoke command',{retryable:true});
}
try {
  const blueprint=JSON.parse(await readFile(blueprintPath,'utf8'));
  const client=await createPreprodClient(blueprint,new FileAnchorStore(statePath));
  if(!await client.checkCardanoHealth()) throw new Error('Koios health check failed');
  for(const input of inputs) {
    const receipt=await confirm(client,input);
    if(!await client.verifyAnchoringReceipt(receipt)) throw new Error('Receipt verification failed');
    console.log(`${input.submissionId}: confirmed ${receipt.txHash}`);
    console.log(`Explorer: ${receipt.explorerUrl}`);
  }
  console.log('Both independent synthetic commitments verified.');
} catch(error) {
  if(error instanceof CardanoError) console.error(`${error.code}: ${error.message}`);
  else console.error('Smoke test could not complete. Check blueprint, provider, and local configuration.');
  process.exitCode=1;
}
