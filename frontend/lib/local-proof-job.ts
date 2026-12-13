export class LocalProverConnectionError extends Error {}

type ProofJobStatus = { proof: string } | { pending: true };

export async function waitForLocalProof(
  id: string,
  readStatus: (id: string) => Promise<ProofJobStatus>,
  { intervalMs = 750, timeoutMs = 150_000 } = {},
): Promise<string> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
    try {
      const status = await readStatus(id);
      if ('proof' in status) return status.proof;
    } catch (cause) {
      if (!(cause instanceof LocalProverConnectionError)) throw cause;
    }
  }
  throw new Error('Midnight is taking too long to generate a proof. Check CyberShield Companion and retry.');
}
