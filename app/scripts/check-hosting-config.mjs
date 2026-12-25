import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const config = JSON.parse(await readFile(resolve(root, 'firebase.json'), 'utf8'));
const packageConfig = JSON.parse(
  await readFile(resolve(root, 'package.json'), 'utf8'),
);
const firestoreRules = await readFile(resolve(root, 'firestore.rules'), 'utf8');
const storageRules = await readFile(resolve(root, 'storage.rules'), 'utf8');
const accountScreen = await readFile(resolve(root, 'src/app/account.tsx'), 'utf8');
const settingsScreen = await readFile(
  resolve(root, 'src/app/(local)/(tabs)/settings.tsx'),
  'utf8',
);
const hosting = config.hosting;
const failures = [];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

expect(hosting?.public === 'dist', 'Firebase Hosting must publish the production dist directory.');
expect(
  hosting?.ignore?.includes('**/*-smoke.html'),
  'Disposable Firebase Authentication diagnostics must never be deployed.',
);
expect(
  hosting?.predeploy === 'npm run verify:hosting',
  'Firebase Hosting must rebuild and validate the production export before deployment.',
);
expect(
  packageConfig.scripts?.['verify:hosting'] ===
    'npm run build:web && npm run check:hosting && npm run check:production-export',
  'The Hosting verification command must build first and validate that exact output last.',
);
expect(hosting?.cleanUrls === true, 'Firebase Hosting must keep clean URLs enabled.');
expect(config.firestore?.rules === 'firestore.rules', 'Firebase must deploy the reviewed Firestore rules.');
expect(config.storage?.rules === 'storage.rules', 'Firebase Storage must deploy default-deny rules.');
expect(
  firestoreRules.includes('request.auth.uid == uid'),
  'Firestore rules must enforce owner identity.',
);
expect(
  firestoreRules.includes('allow read, write: if false;'),
  'Firestore rules must retain a default-deny catch-all.',
);
expect(
  storageRules.includes('allow read, write: if false;'),
  'Firebase Storage must remain disabled until audio-upload scope is reviewed.',
);

const globalHeaders = new Map(
  (hosting?.headers ?? [])
    .find((entry) => entry.source === '!/account{,/**}')
    ?.headers?.map((header) => [header.key.toLowerCase(), header.value]) ?? [],
);
expect(
  globalHeaders.get('cross-origin-opener-policy') === 'same-origin',
  'COOP must remain same-origin for expo-sqlite web.',
);
expect(
  globalHeaders.get('cross-origin-embedder-policy') === 'require-corp',
  'COEP must remain require-corp for expo-sqlite web.',
);
expect(globalHeaders.get('x-content-type-options') === 'nosniff', 'nosniff header is required.');
expect(globalHeaders.get('content-security-policy')?.includes("'wasm-unsafe-eval'"),
  'SQLite WASM compilation must be permitted without enabling JavaScript unsafe-eval.');
expect(!globalHeaders.get('content-security-policy')?.includes("'unsafe-eval'"),
  'JavaScript unsafe-eval must stay disabled.');
expect(
  globalHeaders.get('content-security-policy')?.includes("object-src 'none'"),
  'The app must block plugin/object execution with a Content Security Policy.',
);
expect(
  globalHeaders.get('content-security-policy')?.includes("frame-ancestors 'none'"),
  'The app must prevent clickjacking with frame-ancestors.',
);
expect(
  globalHeaders.get('content-security-policy')?.includes(
    "'sha256-67fhrP0+BkBqmgGGXTtgiVO/9EQs3QruYNU/7fnRkI8='",
  ),
  'The Expo Router hydration script must use its exact CSP hash.',
);
expect(
  globalHeaders.get('permissions-policy')?.includes('microphone=()'),
  'The web app must deny unneeded microphone access.',
);
expect(
  globalHeaders.get('cache-control')?.includes('must-revalidate'),
  'Route documents must revalidate so new releases appear immediately.',
);

const accountHeaderIndex = (hosting?.headers ?? []).findIndex(
  (entry) => entry.regex === '^[/\\\\]account(?:[/\\\\].*)?$',
);
const globalHeaderIndex = (hosting?.headers ?? []).findIndex(
  (entry) => entry.source === '!/account{,/**}',
);
const accountHeaders = new Map(
  (hosting?.headers ?? [])[accountHeaderIndex]?.headers?.map((header) => [
    header.key.toLowerCase(),
    header.value,
  ]) ?? [],
);
expect(accountHeaderIndex >= 0, 'The account route must define its own headers.');
expect(
  globalHeaderIndex < accountHeaderIndex,
  'The account header rule must follow the strict rule so it also overrides Firebase emulator glob behavior on Windows.',
);
expect(
  accountHeaders.get('cross-origin-opener-policy') === 'same-origin-allow-popups',
  'The account route must preserve the Firebase popup opener relationship.',
);
expect(
  accountHeaders.get('cross-origin-embedder-policy') === 'unsafe-none',
  'The account route must allow Firebase Auth helper resources.',
);
expect(
  accountHeaders.get('x-content-type-options') === 'nosniff',
  'The account route must retain the nosniff security header.',
);
expect(
  accountHeaders.get('content-security-policy') ===
    globalHeaders.get('content-security-policy'),
  'The account route must retain the global Content Security Policy.',
);
expect(
  accountHeaders.get('permissions-policy') === globalHeaders.get('permissions-policy'),
  'The account route must retain the global Permissions Policy.',
);
expect(
  accountHeaders.get('cache-control')?.includes('must-revalidate'),
  'The account document must revalidate so auth fixes appear immediately.',
);
expect(
  settingsScreen.includes("location.assign('/account')"),
  'Web navigation into /account must reload the popup-compatible document headers.',
);
expect(
  accountScreen.includes("location.assign('/')"),
  'Leaving /account on web must reload the SQLite isolation headers.',
);

const assetHeaders = new Map(
  (hosting?.headers ?? [])
    .find((entry) => entry.regex === '^[/\\\\]_expo[/\\\\]static[/\\\\].*$')
    ?.headers?.map((header) => [header.key.toLowerCase(), header.value]) ?? [],
);
expect(
  assetHeaders.get('cache-control')?.includes('immutable'),
  'Hashed Expo assets must keep immutable caching.',
);
const bundledAssetHeaders = new Map(
  (hosting?.headers ?? [])
    .find((entry) => entry.regex === '^[/\\\\]assets[/\\\\].*$')
    ?.headers?.map((header) => [header.key.toLowerCase(), header.value]) ?? [],
);
expect(
  bundledAssetHeaders.get('cache-control')?.includes('immutable'),
  'Hashed fonts and bundled media must keep immutable caching.',
);

if (failures.length > 0) {
  console.error('Hosting configuration checks failed:');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Hosting configuration checks passed.');
}
