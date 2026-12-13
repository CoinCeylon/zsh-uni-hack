import image from '../../frontend/lib/companion-proof-image.json' with { type: 'json' };
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const commands = {
  timeout: 12_000,
  windowsHide: true,
};

export const dockerGuides = {
  win32: 'https://docs.docker.com/desktop/setup/install/windows-install/',
  darwin: 'https://docs.docker.com/desktop/setup/install/mac-install/',
  linux: 'https://docs.docker.com/engine/install/',
};

export function isLocalDockerEndpoint(endpoint) {
  return /^unix:\/\/\/(?!\/)[^\s]+$/.test(endpoint) ||
    /^npipe:\/\/\/\/\.\/pipe\/[a-z0-9_.-]+$/i.test(endpoint);
}

function findDocker(platform, env) {
  const candidates = platform === 'win32' ? [
    env.ProgramFiles && join(env.ProgramFiles, 'Docker', 'Docker', 'resources', 'bin', 'docker.exe'),
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'DockerDesktop', 'resources', 'bin', 'docker.exe'),
  ] : platform === 'darwin' ? ['/Applications/Docker.app/Contents/Resources/bin/docker'] : [];
  return candidates.find((path) => path && existsSync(path)) ?? 'docker';
}

async function invoke(executable, args, { endpoint, timeout, env }) {
  // Pin the checked local socket even if the user's Docker context changes.
  const { DOCKER_HOST, DOCKER_CONTEXT, ...localEnv } = env;
  const argv = endpoint ? ['--host', endpoint, ...args] : args;
  return (await exec(executable, argv, { ...commands, env: endpoint ? localEnv : env, timeout })).stdout.trim();
}

export function createDockerSetup({ platform = process.platform, env = process.env, executable, run = invoke } = {}) {
  const missingCli = platform === 'win32'
    ? 'The Docker CLI was not found. Install Docker Desktop for Windows using Docker installation help, start it in Linux container mode, then check again.'
    : 'Install Docker on this device, then check again.';
  const call = (args, options = {}) => run(executable ?? findDocker(platform, env), args, { env, timeout: commands.timeout, ...options });

  async function resolveLocal() {
    let endpoint;
    try {
      endpoint = (!env.DOCKER_CONTEXT && env.DOCKER_HOST) ||
        await call(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error(missingCli);
      throw new Error('CyberShield could not read the Docker context. Select a local Docker context and check again.');
    }
    if (!isLocalDockerEndpoint(endpoint)) throw new Error('Select a local Docker context before continuing.');
    return endpoint;
  }

  async function prepare(progress = () => {}) {
    const endpoint = await resolveLocal();
    let os;
    try {
      os = await call(['info', '--format', '{{.OSType}}'], { endpoint });
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error(missingCli);
      throw new Error('Start Docker and verify this OS account can use it, then check again.');
    }
    if (os !== 'linux') throw new Error('Switch Docker Desktop to Linux containers and check again.');
    try {
      await call(['image', 'inspect', image], { endpoint });
      return;
    } catch {
      progress('Downloading the pinned Midnight image…');
    }
    try {
      await call(['pull', image], { endpoint, timeout: 10 * 60_000 });
      await call(['image', 'inspect', image], { endpoint });
    } catch {
      throw new Error('The Midnight image could not be prepared. Check Docker and your network, then try again.');
    }
  }

  let proofEndpoint;
  return {
    prepare,
    start: async () => {
      try {
        if (platform === 'linux') await run('systemctl', ['--user', 'start', 'docker.service'], { env, timeout: 45_000 });
        else await call(['desktop', 'start', '--detach']);
      } catch (error) {
        if (platform === 'win32' && error.code === 'ENOENT') throw new Error(missingCli);
        throw new Error(platform === 'linux'
          ? 'Open the Docker installation help or start your local Docker engine, then check again.'
          : 'Open Docker Desktop from your applications, or use the installation help if Docker is missing.');
      }
    },
    exec: async (args) => {
      proofEndpoint ??= await resolveLocal();
      return call(args, { endpoint: proofEndpoint, timeout: 20_000 });
    },
  };
}
