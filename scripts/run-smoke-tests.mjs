import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Setiap file *.test.ts dibundel lalu dijalankan dengan node --test.
const testFiles = (await readdir('tests'))
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => path.join('tests', name));

const workDir = await mkdtemp(path.join(tmpdir(), 'stream-scraper-smoke-'));
const outDir = path.join(workDir, 'out');

try {
  await build({
    entryPoints: testFiles,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outdir: outDir
  });

  const bundled = (await readdir(outDir)).map((name) => path.join(outDir, name));
  const result = spawnSync(process.execPath, ['--test', ...bundled], {
    stdio: 'inherit'
  });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(workDir, { recursive: true, force: true });
}
