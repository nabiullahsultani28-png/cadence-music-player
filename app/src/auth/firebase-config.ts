export interface FirebasePublicConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export const firebasePublicConfig: FirebasePublicConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY?.trim() ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ?? '',
  messagingSenderId:
    process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID?.trim() ?? '',
};

const requiredConfigFields = [
  'apiKey',
  'authDomain',
  'projectId',
  'appId',
] as const satisfies readonly (keyof FirebasePublicConfig)[];

export function firebaseAppOptionsMatch(
  options: Partial<Record<keyof FirebasePublicConfig, unknown>>,
  config: FirebasePublicConfig,
): boolean {
  return requiredConfigFields.every(
    (field) => String(options[field] ?? '') === config[field],
  );
}

export function getMissingFirebaseConfigFields(
  config: FirebasePublicConfig,
): (keyof FirebasePublicConfig)[] {
  return requiredConfigFields.filter((field) => !config[field].trim());
}

export const missingFirebaseConfigFields = getMissingFirebaseConfigFields(
  firebasePublicConfig,
);
export const isFirebaseConfigured = missingFirebaseConfigFields.length === 0;

export const firebaseAuthEmulatorUrl =
  process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL?.trim() ||
  'http://127.0.0.1:9099';

const localAuthEmulatorHosts = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
  // Android Emulator's host-machine loopback alias.
  '10.0.2.2',
]);

export function isSafeAuthEmulatorConfiguration({
  enabled,
  projectId,
  url,
}: {
  enabled: string | undefined;
  projectId: string;
  url: string;
}): boolean {
  if (enabled !== 'true' || !projectId.startsWith('demo-')) return false;

  try {
    const parsedUrl = new URL(url);
    return (
      parsedUrl.protocol === 'http:' &&
      localAuthEmulatorHosts.has(parsedUrl.hostname) &&
      !parsedUrl.username &&
      !parsedUrl.password &&
      (parsedUrl.pathname === '' || parsedUrl.pathname === '/') &&
      !parsedUrl.search &&
      !parsedUrl.hash
    );
  } catch {
    return false;
  }
}

export const shouldUseAuthEmulator = isSafeAuthEmulatorConfiguration({
  enabled: process.env.EXPO_PUBLIC_USE_FIREBASE_AUTH_EMULATOR,
  projectId: firebasePublicConfig.projectId,
  url: firebaseAuthEmulatorUrl,
});
