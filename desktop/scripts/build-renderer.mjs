import { spawnSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Stages the mobile project's Expo web export as this shell's renderer.
 *
 * The desktop app deliberately has NO UI code of its own — it runs the exact
 * bundle that ships to the web, so the front end and data layer can never drift
 * between platforms.
 *
 * Pass --reuse-export to skip the (slow) Expo export and stage whatever is
 * already in `app/dist`.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mobileRoot = resolve(root, '..', 'app');
const exportDirectory = join(mobileRoot, 'dist');
const rendererDirectory = join(root, 'renderer');
const resourcesDirectory = join(root, 'resources');

const reuseExport = process.argv.includes('--reuse-export');

if (reuseExport) {
  await assertDirectory(
    exportDirectory,
    'No existing export found. Run without --reuse-export to build one.',
  );
  console.log('Reusing the existing Expo web export.');
} else {
  runNode(
    [join(mobileRoot, 'node_modules', 'expo', 'bin', 'cli'), 'export', '--platform', 'web'],
    mobileRoot,
    'expo export',
  );
  runNode(
    [join(mobileRoot, 'scripts', 'prepare-web-output.mjs')],
    mobileRoot,
    'prepare-web-output',
  );
}

await assertDirectory(exportDirectory, 'The Expo web export produced no dist directory.');

await clearRendererDirectory();
await cp(exportDirectory, rendererDirectory, { recursive: true });

await writeFile(
  join(rendererDirectory, '.desktop-headers.json'),
  `${JSON.stringify(await headerRulesFromHosting(), null, 2)}\n`,
  'utf8',
);

await mkdir(resourcesDirectory, { recursive: true });
await cp(
  join(mobileRoot, 'assets', 'images', 'app-icon-v2.png'),
  join(resourcesDirectory, 'icon.png'),
);

console.log(`Staged renderer from ${exportDirectory}`);

/**
 * Derives the desktop document headers from the mobile project's
 * `firebase.json`, so the shell and Firebase Hosting cannot drift apart.
 *
 * Two rules matter and both are asserted rather than assumed:
 *  - music routes must be cross-origin isolated, or expo-sqlite's
 *    SharedArrayBuffer worker cannot open the library database at all;
 *  - /account must NOT be, or the Firebase sign-in popup is blocked.
 */
async function headerRulesFromHosting() {
  const hosting = JSON.parse(await readFile(join(mobileRoot, 'firebase.json'), 'utf8'));
  const rules = hosting?.hosting?.headers;
  if (!Array.isArray(rules)) {
    throw new Error('firebase.json has no hosting.headers array to derive desktop headers from.');
  }

  const toMap = (rule) =>
    Object.fromEntries((rule.headers ?? []).map((header) => [header.key, header.value]));

  const accountRule = rules.find((rule) => mentionsAccount(rule) && !isNegated(rule));
  const defaultRule = rules.find((rule) => mentionsAccount(rule) && isNegated(rule));

  if (!accountRule || !defaultRule) {
    throw new Error(
      'Could not find the account and non-account header rules in firebase.json. ' +
        'Update scripts/build-renderer.mjs to match the new hosting configuration.',
    );
  }

  const defaultHeaders = toMap(defaultRule);
  const accountHeaders = toMap(accountRule);

  if (
    defaultHeaders['Cross-Origin-Opener-Policy'] !== 'same-origin' ||
    defaultHeaders['Cross-Origin-Embedder-Policy'] !== 'require-corp'
  ) {
    throw new Error(
      'The non-account hosting rule no longer requests cross-origin isolation. ' +
        'expo-sqlite web needs it; refusing to build a renderer that cannot open its database.',
    );
  }

  const immutableRule = rules.find((rule) =>
    (rule.regex ?? rule.source ?? '').includes('_expo'),
  );
  const immutableCacheControl =
    toMap(immutableRule ?? {})['Cache-Control'] ?? 'public, max-age=31536000, immutable';

  return { default: defaultHeaders, account: accountHeaders, immutableCacheControl };
}

function mentionsAccount(rule) {
  return (rule.regex ?? rule.source ?? '').includes('account');
}

function isNegated(rule) {
  const pattern = rule.regex ?? rule.source ?? '';
  return pattern.startsWith('!');
}

/**
 * Windows keeps a handle on a just-emptied directory for a moment (the search
 * indexer and Defender both do this), so a plain recursive remove intermittently
 * fails with EBUSY. Retrying briefly is enough; an emptied-but-undeletable
 * directory is also fine to copy into.
 */
async function clearRendererDirectory() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(rendererDirectory, { recursive: true, force: true });
      return;
    } catch (error) {
      if (error.code !== 'EBUSY' && error.code !== 'EPERM' && error.code !== 'ENOTEMPTY') {
        throw error;
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 300 * (attempt + 1)));
    }
  }

  const leftovers = await readdir(rendererDirectory).catch(() => []);
  if (leftovers.length > 0) {
    throw new Error(
      `Could not clear ${rendererDirectory} — close anything using it and retry.`,
    );
  }
}

function runNode(args, cwd, label) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}.`);
  }
}

async function assertDirectory(directory, message) {
  try {
    if ((await stat(directory)).isDirectory()) {
      return;
    }
  } catch {
    // Fall through to the shared error below.
  }
  throw new Error(message);
}
