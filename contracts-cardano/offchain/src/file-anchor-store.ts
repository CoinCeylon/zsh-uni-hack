import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AnchorRecord, AnchorStore } from './anchor.js';
import { CardanoError } from './errors.js';

interface State { readonly pendingId: string | null; readonly records: readonly AnchorRecord[] }
function code(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}
function invalid(): never { throw new CardanoError('INTEGRITY', 'Invalid local anchor state; reconcile before continuing'); }
/** Durable single-host store for the synthetic smoke test, not a distributed backend database. */
export class FileAnchorStore implements AnchorStore {
  private readonly lock: string;
  constructor(private readonly file: string) { this.lock = `${file}.lock`; }
  async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const handle = await open(this.lock, 'wx', 0o600).catch(error => {
      if (code(error) === 'EEXIST') throw new CardanoError('CONFLICT', 'Local anchor state is locked; reconcile stale locks before retrying');
      throw error;
    });
    try { return await operation(); }
    finally { await handle.close(); await unlink(this.lock); }
  }
  private async read(): Promise<State> {
    let content: string;
    try { content = await readFile(this.file, 'utf8'); }
    catch(error) { if(code(error)==='ENOENT') return {pendingId:null,records:[]}; throw error; }
    let value: unknown;
    try { value=JSON.parse(content); } catch { return invalid(); }
    if (!value || typeof value !== 'object' || !('records' in value) || !Array.isArray(value.records) ||
        !('pendingId' in value) || (value.pendingId !== null && typeof value.pendingId !== 'string')) return invalid();
    const records = value.records as AnchorRecord[];
    if (records.some(record => !record || typeof record.commitment?.submissionId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(record.fingerprint) || !/^[a-f0-9]{64}$/.test(record.salt) ||
      !/^[a-f0-9]{64}$/.test(record.signed?.txHash) || !/^(?:[a-fA-F0-9]{2})+$/.test(record.signed?.cbor))) return invalid();
    const ids = records.map(record => record.commitment.submissionId);
    if (new Set(ids).size !== ids.length || (value.pendingId !== null && !ids.includes(value.pendingId))) return invalid();
    return {pendingId:value.pendingId,records};
  }
  private async write(state: State): Promise<void> {
    const path=`${this.file}.${randomUUID()}.tmp`;
    const handle=await open(path,'wx',0o600);
    try {
      await handle.writeFile(JSON.stringify(state)); await handle.sync();
    } finally { await handle.close(); }
    await rename(path,this.file);
    const directory=await open(dirname(this.file),'r');
    try { await directory.sync(); } finally { await directory.close(); }
  }
  async get(id:string):Promise<AnchorRecord|undefined> { return (await this.read()).records.find(x=>x.commitment.submissionId===id); }
  async pendingSubmissionId():Promise<string|undefined> { return (await this.read()).pendingId??undefined; }
  async save(id:string,record:AnchorRecord):Promise<void> {
    const state=await this.read();
    if (record.commitment.submissionId!==id || state.pendingId!==null || state.records.some(x=>x.commitment.submissionId===id))
      throw new CardanoError('CONFLICT','Anchor record already exists or another transaction is pending');
    await this.write({pendingId:id,records:[...state.records,record]});
  }
  async markConfirmed(id:string):Promise<void> {
    const state=await this.read();
    if(state.pendingId===id) await this.write({...state,pendingId:null});
  }
}
