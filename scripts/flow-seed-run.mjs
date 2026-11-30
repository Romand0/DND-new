import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = process.cwd();
const CACHE_DIR = path.join(ROOT, 'node_modules/.cache/flow-seed');
const OUT_FILE = path.join(CACHE_DIR, 'build-flow-seed.mjs');
const check = process.argv.includes('--check');

async function run() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  await build({
    entryPoints: [path.join(ROOT, 'scripts/build-flow-seed.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    outfile: OUT_FILE,
    alias: { '@': path.join(ROOT, 'src') },
    logLevel: 'error',
  });

  const mod = await import(`${pathToFileURL(OUT_FILE).href}?t=${Date.now()}`);
  mod.main(check);
}

run().catch(err => {
  console.error(`[flow-seed] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
