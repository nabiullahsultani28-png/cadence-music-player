import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const appConfig = JSON.parse(await readFile(resolve(root, 'app.json'), 'utf8')).expo;
const packageJson = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const manifest = await readFile(
  resolve(root, 'android/app/src/main/AndroidManifest.xml'),
  'utf8',
);

const failures = [];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

const audioPlugin = appConfig.plugins.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-audio',
);
const mediaPlugin = appConfig.plugins.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-media-library',
);
const blocked = new Set(appConfig.android?.blockedPermissions ?? []);

expect(appConfig.orientation === 'default', 'Expo orientation must remain unlocked.');
expect(
  packageJson.expo?.autolinking?.exclude?.includes('react-native-audio-api'),
  'Local Windows builds must keep the long-path waveform decoder excluded.',
);
expect(
  packageJson.scripts?.['eas-build-pre-install']?.includes('configure-eas-autolinking.mjs'),
  'EAS builds must restore the waveform decoder through the pre-install hook.',
);
expect(audioPlugin?.[1]?.recordAudioAndroid === false, 'Android recording must remain disabled.');
expect(audioPlugin?.[1]?.microphonePermission === false, 'iOS microphone permission must remain disabled.');
expect(mediaPlugin?.[1]?.photosPermission === false, 'Photo-library read permission must remain disabled.');
expect(mediaPlugin?.[1]?.savePhotosPermission === false, 'Photo-library write permission must remain disabled.');
expect(
  JSON.stringify(mediaPlugin?.[1]?.granularPermissions) === JSON.stringify(['audio']),
  'Media Library access must remain audio-only.',
);
expect(blocked.has('android.permission.RECORD_AUDIO'), 'RECORD_AUDIO must remain blocked.');
expect(
  blocked.has('android.permission.READ_MEDIA_VISUAL_USER_SELECTED'),
  'Visual media permission must remain blocked.',
);
expect(
  /android:name="android\.permission\.RECORD_AUDIO"\s+tools:node="remove"/.test(manifest),
  'Native manifest must remove RECORD_AUDIO contributed by dependencies.',
);
expect(
  /android:name="android\.permission\.READ_MEDIA_VISUAL_USER_SELECTED"\s+tools:node="remove"/.test(manifest),
  'Native manifest must remove visual media access contributed by dependencies.',
);
expect(
  /android:name="\.MainActivity"[^>]*android:screenOrientation="unspecified"/.test(manifest),
  'MainActivity orientation must remain unlocked.',
);

if (failures.length > 0) {
  console.error('Native privacy/configuration checks failed:');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Native privacy/configuration checks passed.');
}
