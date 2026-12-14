import image from '../../frontend/lib/companion-proof-image.json' with { type: 'json' };
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const proofImageDigest = image.split('@sha256:')[1];
const proofParametersMount = `type=volume,source=cybershield-midnight-params-${proofImageDigest},target=/var/cache/midnight/zk-params`;

class ProofServerError extends Error {
  name = 'ProofServerError';
}

function listenCheck(port) {
  return new Promise((resolve) => {
    const socket = createConnection(port, '127.0.0.1');
    const finish = (listening) => { socket.destroy(); resolve(listening); };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(1000, () => finish(false));
  });
}

async function healthCheck(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1200) });
    return res.ok && (await res.json()).status === 'ok';
  } catch {
    return false;
  }
}

export function createProofServer({
  port = 6300,
  name = 'cybershield-proof-' + randomUUID(),
  idleMs = 120_000,
  timeoutMs = 25_000,
  pollMs = 300,
  isListening = () => listenCheck(port),
  isHealthy = () => healthCheck(port),
  dockerExecutable = 'docker',
  docker = (args) => exec(dockerExecutable, args, { timeout: 20_000, windowsHide: true }),
} = {}) {
  let owned = false;
  let starting;
  let stopping;
  let idle;
  let active = 0;
  let closed = false;

  function stop() {
    if (stopping) return stopping;
    if (!owned) return Promise.resolve();
    stopping = docker(['stop', name]).then(() => {
      owned = false;
    }, () => {
      // A stopped or failed --rm container has already been removed.
      owned = false;
    }).finally(() => { stopping = undefined; });
    return stopping;
  }

  async function start() {
    if (stopping) await stopping;
    if (owned && await isHealthy()) return;
    if (owned) await stop();
    if (await isListening()) {
      throw new ProofServerError(`Port ${port} is already in use. Stop the other proof server before submitting.`);
    }
    owned = true;
    try {
      await docker(['run', '--detach', '--rm', '--pull=never', '--name', name,
        '--publish', `127.0.0.1:${port}:6300`, '--mount', proofParametersMount, image]);
    } catch {
      await stop();
      throw new ProofServerError('Could not start Midnight. Check that your approved Docker engine is running and IT installed the pinned proof-server image.');
    }
    const deadline = Date.now() + timeoutMs;
    while (!closed && Date.now() < deadline) {
      if (await isHealthy()) return;
      await delay(pollMs);
    }
    await stop();
    throw new ProofServerError('The Midnight proof server did not become ready. Try submitting again.');
  }

  return {
    async withServer(operation) {
      if (closed) throw new ProofServerError('The CyberShield companion is shutting down.');
      clearTimeout(idle);
      active++;
      try {
        starting ??= start().finally(() => { starting = undefined; });
        await starting;
        if (closed) throw new ProofServerError('The CyberShield companion is shutting down.');
        return await operation();
      } finally {
        active--;
        if (!active && !closed) {
          idle = setTimeout(() => { void stop(); }, idleMs);
          idle.unref();
        }
      }
    },
    async close() {
      closed = true;
      clearTimeout(idle);
      await starting?.catch(() => undefined);
      await stop();
    },
  };
}
