import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outdir = join(root, 'build');

await rm(outdir, { recursive: true, force: true });

/**
 * Main and preload are bundled to CommonJS: a sandboxed preload must be CJS,
 * and bundling means the packaged app ships no node_modules at all — only
 * `electron` stays external because the runtime provides it.
 */
const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
};

await build({
  ...common,
  entryPoints: [join(root, 'src', 'main.ts')],
  outfile: join(outdir, 'main.js'),
});

await build({
  ...common,
  entryPoints: [join(root, 'src', 'preload.ts')],
  outfile: join(outdir, 'preload.js'),
});

console.log('Built Cadence Desktop main and preload bundles.');
