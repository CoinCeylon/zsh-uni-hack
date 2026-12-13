import { api, post } from './api';
import { LocalProverConnectionError, waitForLocalProof } from './local-proof-job';

const anonymous = { credentials: 'omit', referrerPolicy: 'no-referrer' } as const;

async function requestDevice<T>(path: string, input: object, timeout: number, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch('http://127.0.0.1:6301/' + path, {
      ...anonymous,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    if (cause instanceof DOMException && cause.name === 'TimeoutError') {
      throw new LocalProverConnectionError('The local Midnight member prover timed out. Check the service on port 6301, then try again.');
    }
    throw new LocalProverConnectionError(
      'Could not reach the Midnight member prover at 127.0.0.1:6301. ' +
      'Start CyberShield Companion on this workstation. ' +
      'If it is already running, check the frontend origin and allow local network access if your browser asks.'
    );
  }
  if (path === 'status' && response.status === 404) {
    throw new Error('An older member prover is running on port 6301. Quit it and start the current CyberShield Companion.');
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The service on port 6301 did not return a CyberShield response. Check that CyberShield Companion is running.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The local Midnight prover could not complete the request.');
  return result as T;
}

export type EnrollmentStatus =
  | { status: 'available' | 'unavailable' }
  | { status: 'enrolled'; commitment: string };

export type LocalDeviceStatus = { commitment: string | null };

export function enrolledDeviceIssue(commitment: string, local: LocalDeviceStatus): string | undefined {
  if (!local.commitment) {
    return 'This account is already enrolled, but the companion has no device credential. Open CyberShield on the original enrolled workstation using the same OS account and companion profile.';
  }
  if (local.commitment !== commitment) {
    return 'This companion has a different device credential. Use the original enrolled workstation and companion profile for this analyst account.';
  }
}

export async function checkLocalDevice(signal: AbortSignal): Promise<LocalDeviceStatus> {
  const status = await requestDevice<(LocalDeviceStatus & { ready: boolean }) | null>('status', {}, 3000, signal);
  if (!status?.ready || (status.commitment !== null && !/^[a-f0-9]{64}$/.test(status.commitment))) {
    throw new Error('The service on port 6301 did not report a valid CyberShield device status.');
  }
  return status;
}

export async function enrollMemberDevice(): Promise<string> {
  const account = await api<EnrollmentStatus>('account/midnight-enrollment');
  if (account.status === 'enrolled') return account.commitment;
  if (account.status !== 'available') throw new Error('Live device enrollment is unavailable.');
  const { commitment } = await requestDevice<{ commitment: string }>('enrollment', {}, 10_000);
  await post('account/midnight-enrollment', { commitment });
  return commitment;
}

export async function requestMemberProof(input: {
  type: string;
  value: string;
  category: string;
  contractAddress?: string;
  preview?: { detectedAt: string; sector?: string; techniques?: string[] };
}): Promise<string> {
  if (!input.contractAddress) throw new Error('The backend did not provide the active Midnight contract address.');
  const local = await checkLocalDevice(AbortSignal.timeout(5000));
  if (!local.commitment) {
    throw new Error('The companion has no device credential. If your account is already enrolled, use the original enrolled workstation and companion profile. Otherwise, select Set up this device.');
  }
  const { leaves, merkleRoot } = await api<{ leaves: string[]; merkleRoot: string }>('midnight/membership', anonymous);
  if (!leaves.includes(local.commitment)) {
    throw new Error('This device credential is missing from the active Midnight membership. Check the enrollment status or contact the CyberShield administrator.');
  }
  const { id } = await requestDevice<{ id: string }>('proof-jobs', { ...input, leaves, merkleRoot }, 5000);
  return waitForLocalProof(id, (jobId) =>
    requestDevice<{ proof: string } | { pending: true }>('proof-jobs/status', { id: jobId }, 5000));
}
