import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const webJsDirectory = resolve(dist, '_expo/static/js/web');
const COMMON_CHUNK_MARKER = '/* cadence: inlined __common chunk for worker scope */';
const notFoundSource = resolve(dist, '+not-found.html');
const notFoundTarget = resolve(dist, '404.html');

const parseEnv = (source) =>
  Object.fromEntries(
    source
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const separator = line.indexOf('=');
        const key = line.slice(0, separator).trim();
        const value = line.slice(separator + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
        return [key, value];
      }),
  );

let productionFileEnv = {};
try {
  productionFileEnv = parseEnv(
    await readFile(resolve(root, '.env.production.local'), 'utf8'),
  );
} catch {
  // CI can provide the same public Firebase values through its environment.
}

const publicValue = (key) =>
  process.env[key]?.trim() || productionFileEnv[key]?.trim() || '';

// Firebase Hosting automatically serves 404.html for unmatched clean URLs.
// Expo Router names its generated route +not-found.html, so bridge the naming
// convention after every static export without changing the route itself.
await copyFile(notFoundSource, notFoundTarget);

await inlineCommonChunkIntoWorkers();

/**
 * Metro hoists modules shared by two or more web bundles into a `__common`
 * chunk. index.html loads that chunk before the entry bundle, so the page is
 * fine — but a Web Worker loads ONLY its own bundle, and expo-sqlite's worker
 * needs those shared Babel helpers. Left alone it throws
 * `Requiring unknown module "1288"` the moment it starts, the SQLite worker
 * never boots, and every screen behind the database hangs until the 20s
 * startup timeout fires.
 *
 * The fix appends the common module definitions to each worker bundle, just
 * before its trailing `__r(<entry>)` call — exactly the order the page uses:
 * runtime, then definitions, then execute.
 */
async function inlineCommonChunkIntoWorkers() {
  let entries;
  try {
    entries = await readdir(webJsDirectory);
  } catch {
    // A non-static export has no web JS directory; nothing to repair.
    return;
  }

  const commonChunks = entries.filter(
    (name) => name.startsWith('__common-') && name.endsWith('.js'),
  );
  const workerBundles = entries.filter(
    (name) => name.startsWith('worker-') && name.endsWith('.js'),
  );
  if (commonChunks.length === 0 || workerBundles.length === 0) {
    return;
  }

  const commonSource = (
    await Promise.all(
      commonChunks.map((name) => readFile(resolve(webJsDirectory, name), 'utf8')),
    )
  ).join('\n');

  for (const name of workerBundles) {
    const workerPath = resolve(webJsDirectory, name);
    const source = await readFile(workerPath, 'utf8');
    if (source.includes(COMMON_CHUNK_MARKER)) {
      continue;
    }

    // Metro ends a bundle by executing its entry module.
    const match = /\n__r\((\d+)\);\s*$/.exec(source);
    if (!match) {
      throw new Error(
        `${name} does not end with the expected Metro __r(<id>) call. ` +
          'Update scripts/prepare-web-output.mjs before shipping this export — ' +
          'without the shared modules the SQLite worker cannot start.',
      );
    }

    const patched = `${source.slice(0, match.index)}\n${COMMON_CHUNK_MARKER}\n${commonSource}\n__r(${match[1]});\n`;
    await writeFile(workerPath, patched, 'utf8');
    console.log(`Inlined shared modules into ${name}.`);
  }
}

const index = await readFile(resolve(dist, 'index.html'), 'utf8');
if (!index.includes('<title') || !index.includes('name="description"')) {
  throw new Error('The production web export is missing title or description metadata.');
}

// This hidden manifest records the configuration intended for this exact
// export. Firebase Hosting ignores dotfiles; the deployment validator compares
// it with both the registered Web app and the generated JavaScript.
await writeFile(
  resolve(dist, '.auth-build-config.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      firebase: {
        apiKey: publicValue('EXPO_PUBLIC_FIREBASE_API_KEY'),
        authDomain: publicValue('EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN'),
        projectId: publicValue('EXPO_PUBLIC_FIREBASE_PROJECT_ID'),
        storageBucket: publicValue('EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET'),
        messagingSenderId: publicValue(
          'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
        ),
        appId: publicValue('EXPO_PUBLIC_FIREBASE_APP_ID'),
      },
      authEmulatorEnabled:
        publicValue('EXPO_PUBLIC_USE_FIREBASE_AUTH_EMULATOR') === 'true',
    },
    null,
    2,
  )}\n`,
  'utf8',
);

console.log('Prepared Firebase Hosting web output.');
