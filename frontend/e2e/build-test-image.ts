import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HOLD_IMAGE = `
console.log('REVUE_E2E_READY', process.env.REVUE_APP_IMAGE, process.env.REVUE_E2E_OWNER);
process.stdin.resume();
`;

export function assertPrebuiltTestImageAllowed() {
  execFileSync('python3', ['scripts/run-e2e.py', '--check-prebuilt-image'], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    timeout: 30_000,
  });
}

export default function checkPrebuiltTestImage() {
  const prebuiltImage = process.env.REVUE_APP_IMAGE;
  if (prebuiltImage) {
    assertPrebuiltTestImageAllowed();
    execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', prebuiltImage], {
      stdio: ['ignore', 'ignore', 'inherit'],
      timeout: 30_000,
    });
  }
}

export async function leaseTestImage(browserName: string) {
  const runner = spawn('python3', ['scripts/run-e2e.py', process.execPath, '-e', HOLD_IMAGE], {
    cwd: ROOT,
    // The worker releases a ready image after Compose teardown, including on Ctrl+C.
    detached: true,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let interrupted = false;
  const stopBuild = (signal: NodeJS.Signals) => {
    if (interrupted) return;
    interrupted = true;
    runner.kill(signal);
  };
  // Playwright can exit the worker before its signal handler runs.
  const stopBuildOnExit = () => stopBuild('SIGTERM');
  process.on('SIGINT', stopBuild).on('SIGTERM', stopBuild).once('exit', stopBuildOnExit);
  const closed = new Promise<number | null>((resolve, reject) => {
    runner.once('error', reject);
    runner.once('close', resolve);
  });
  const ready = new Promise<{ image: string; owner: string }>((resolve) => {
    const output = createInterface({ input: runner.stdout });
    output.on('line', (line) => {
      const match = /^REVUE_E2E_READY (\S+) ([0-9a-f]{32})$/.exec(line);
      if (!match) console.log(line);
      else if (!interrupted) resolve({ image: match[1], owner: match[2] });
    });
  });
  const image = await Promise.race([
    ready,
    closed.then((status) => {
      throw new Error(`Revue ${browserName} image runner exited before the image was ready (${status ?? 'signal'})`);
    }),
  ]).finally(() => {
    process.off('SIGINT', stopBuild).off('SIGTERM', stopBuild).off('exit', stopBuildOnExit);
  });

  return {
    ...image,
    async release() {
      runner.stdin.end();
      const status = await closed;
      if (status !== 0) throw new Error(`Revue ${browserName} image runner failed to clean up (${status ?? 'signal'})`);
    },
  };
}
