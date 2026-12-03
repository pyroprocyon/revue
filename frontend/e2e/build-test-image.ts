import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HOLD_IMAGE = `
console.log('REVUE_E2E_READY', process.env.REVUE_APP_IMAGE, process.env.REVUE_E2E_OWNER);
process.stdin.resume();
`;

export default function checkPrebuiltTestImage() {
  const prebuiltImage = process.env.REVUE_APP_IMAGE;
  if (prebuiltImage) {
    execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', prebuiltImage], {
      stdio: ['ignore', 'ignore', 'inherit'],
      timeout: 30_000,
    });
  }
}

export async function leaseTestImage(browserName: string) {
  const runner = spawn('python3', ['scripts/run-e2e.py', process.execPath, '-e', HOLD_IMAGE], {
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const closed = new Promise<number | null>((resolve, reject) => {
    runner.once('error', reject);
    runner.once('close', resolve);
  });
  const ready = new Promise<{ image: string; owner: string }>((resolve) => {
    const output = createInterface({ input: runner.stdout });
    output.on('line', (line) => {
      const match = /^REVUE_E2E_READY (\S+) ([0-9a-f]{32})$/.exec(line);
      if (match) resolve({ image: match[1], owner: match[2] });
      else console.log(line);
    });
  });
  const image = await Promise.race([
    ready,
    closed.then((status) => {
      throw new Error(`Revue ${browserName} image runner exited before the image was ready (${status ?? 'signal'})`);
    }),
  ]);

  return {
    ...image,
    async release() {
      runner.stdin.end();
      const status = await closed;
      if (status !== 0) throw new Error(`Revue ${browserName} image runner failed to clean up (${status ?? 'signal'})`);
    },
  };
}
