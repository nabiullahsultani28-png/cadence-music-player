import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// The decoder's C++ object paths exceed Windows' local path limit, so local
// builds keep it excluded. EAS uses Linux/macOS workers and can compile it;
// this pre-install hook mutates only the disposable cloud build workspace.
if (!process.env.EAS_BUILD_PLATFORM) {
  console.log('Not running on EAS Build; local autolinking remains unchanged.');
  process.exit(0);
}

const packagePath = resolve(import.meta.dirname, '..', 'package.json');
const packageJson = JSON.parse(await readFile(packagePath, 'utf8'));
const excluded = packageJson.expo?.autolinking?.exclude;

if (!Array.isArray(excluded)) {
  throw new Error('Expected expo.autolinking.exclude in package.json.');
}

packageJson.expo.autolinking.exclude = excluded.filter(
  (name) => name !== 'react-native-audio-api',
);
if (process.argv.includes('--dry-run')) {
  if (packageJson.expo.autolinking.exclude.includes('react-native-audio-api')) {
    throw new Error('Dry run failed to enable react-native-audio-api.');
  }
  console.log(`Dry run would enable react-native-audio-api for ${process.env.EAS_BUILD_PLATFORM}.`);
  process.exit(0);
}
await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`, 'utf8');
console.log(`Enabled react-native-audio-api for EAS ${process.env.EAS_BUILD_PLATFORM} build.`);
