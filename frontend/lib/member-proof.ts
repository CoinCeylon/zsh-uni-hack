import { api, post } from './api';

const anonymous = { credentials: 'omit', referrerPolicy: 'no-referrer' } as const;

async function requestDevice<T>(path: string, input: object, timeout: number): Promise<T> {
  let response: Response;
  try {
    response = await fetch('http://127.0.0.1:6301/' + path, {
      ...anonymous,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'TimeoutError') {
      throw new Error('The local Midnight member prover timed out. Check the service on port 6301, then try again.');
    }
    throw new Error(
      'Could not reach the Midnight member prover at 127.0.0.1:6301. ' +
      'On this device, run npm run member-prover --prefix backend from the repository root. ' +
      'If it is already running, check the frontend origin and allow local network access if your browser asks.'
    );
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The local Midnight prover could not complete the request.');
  return result as T;
}

export type EnrollmentStatus = { status: 'available' | 'enrolled' | 'unavailable' };

export async function enrollMemberDevice(): Promise<void> {
  const { status } = await api<EnrollmentStatus>('account/midnight-enrollment');
  if (status === 'enrolled') return;
  if (status !== 'available') throw new Error('Live device enrollment is unavailable.');
  const { commitment } = await requestDevice<{ commitment: string }>('enrollment', {}, 10_000);
  await post('account/midnight-enrollment', { commitment });
}

export async function requestMemberProof(input: {
  type: string;
  value: string;
  category: string;
  contractAddress?: string;
}): Promise<string> {
  if (!input.contractAddress) throw new Error('The backend did not provide the active Midnight contract address.');
  const { leaves, merkleRoot } = await api<{ leaves: string[]; merkleRoot: string }>('midnight/membership', anonymous);
  const { proof } = await requestDevice<{ proof: string }>('proof', { ...input, leaves, merkleRoot }, 90_000);
  return proof;
}
