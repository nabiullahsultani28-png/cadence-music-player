import { access, readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const failures = [];

const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map(async (entry) => {
        const path = resolve(directory, entry.name);
        return entry.isDirectory() ? collectFiles(path) : [path];
      }),
    )
  ).flat();
}

const registeredWebApp = JSON.parse(
  await readFile(resolve(root, 'firebase.web-app.json'), 'utf8'),
);
const firebaseProjects = JSON.parse(
  await readFile(resolve(root, '.firebaserc'), 'utf8'),
);
const firebaseConfig = JSON.parse(
  await readFile(resolve(root, 'firebase.json'), 'utf8'),
);
const productionProjectId = firebaseProjects.projects?.default;
const cliProjectId = process.env.GCLOUD_PROJECT?.trim();

expect(
  productionProjectId === registeredWebApp.projectId,
  '.firebaserc must point to the registered Firebase Web app project.',
);
if (cliProjectId) {
  expect(
    cliProjectId === registeredWebApp.projectId,
    `Firebase CLI is targeting ${cliProjectId}, not the registered account project.`,
  );
}

let buildManifest = null;
try {
  buildManifest = JSON.parse(
    await readFile(resolve(dist, '.auth-build-config.json'), 'utf8'),
  );
} catch {
  failures.push(
    'The export configuration manifest is missing. Run npm run build:web.',
  );
}

expect(
  buildManifest?.schemaVersion === 1,
  'The export configuration manifest version is invalid.',
);
expect(
  buildManifest?.authEmulatorEnabled === false,
  'Firebase Auth Emulator mode must be false for Hosting.',
);

for (const [field, registeredValue] of Object.entries(registeredWebApp)) {
  expect(
    typeof registeredValue === 'string' && registeredValue.length > 0,
    `firebase.web-app.json is missing ${field}.`,
  );
  expect(
    buildManifest?.firebase?.[field] === registeredValue,
    `The export configuration does not match the registered Web app ${field}.`,
  );
}

let distFiles = [];
try {
  distFiles = await collectFiles(dist);
} catch {
  failures.push('The production web export is missing. Run npm run build:web.');
}

const textFiles = distFiles.filter(
  (file) =>
    /\.(?:html|js|json)$/i.test(file) &&
    !basename(file).endsWith('-smoke.html'),
);
const javascriptFiles = textFiles.filter((file) => /\.js$/i.test(file));
const htmlFiles = textFiles.filter((file) => /\.html$/i.test(file));
expect(
  javascriptFiles.length > 0,
  'The production web export has no JavaScript bundles.',
);

const routeHeaders = firebaseConfig.hosting?.headers ?? [];
const csp = routeHeaders
  .find((entry) => entry.source === '!/account{,/**}')
  ?.headers?.find((header) => header.key.toLowerCase() === 'content-security-policy')
  ?.value;
expect(typeof csp === 'string', 'Firebase Hosting is missing its Content Security Policy.');

for (const file of htmlFiles) {
  const html = await readFile(file, 'utf8');
  const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const [, source] of inlineScripts) {
    const hash = createHash('sha256').update(source).digest('base64');
    expect(
      csp?.includes(`'sha256-${hash}'`),
      `${basename(file)} contains an inline script not allowed by the Hosting CSP.`,
    );
  }
}

const [javascriptText, deployableText] = await Promise.all([
  Promise.all(javascriptFiles.map((file) => readFile(file, 'utf8'))).then(
    (files) => files.join('\n'),
  ),
  Promise.all(textFiles.map((file) => readFile(file, 'utf8'))).then((files) =>
    files.join('\n'),
  ),
]);

for (const [field, registeredValue] of Object.entries(registeredWebApp)) {
  if (!registeredValue) continue;
  expect(
    javascriptText.includes(registeredValue),
    `The generated JavaScript is missing the registered Web app ${field}.`,
  );
}

// Firebase Auth itself contains the literal `demo-project` for its documented
// mock-token helper. Reject every other concrete demo project identifier while
// allowing that SDK-only constant.
const demoProjectIds = new Set(
  [...deployableText.matchAll(/demo-[a-z0-9-]+/gi)].map((match) => match[0]),
);
const unexpectedDemoProjects = [...demoProjectIds].filter(
  (projectId) => projectId !== 'demo-project',
);
expect(
  unexpectedDemoProjects.length === 0,
  `The web export contains Firebase demo project(s): ${unexpectedDemoProjects.join(', ')}.`,
);
expect(
  !deployableText.includes('demo-api-key'),
  'The web export still contains the local Firebase Auth Emulator API key.',
);

for (const requiredPage of ['account.html', '404.html']) {
  try {
    await access(resolve(dist, requiredPage));
  } catch {
    failures.push(`The web export is missing ${requiredPage}.`);
  }
}

if (failures.length > 0) {
  console.error('Production export checks failed:');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log(
    `Production export is ready for Firebase project ${productionProjectId}.`,
  );
}
