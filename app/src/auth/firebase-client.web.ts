import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  getAuth,
  initializeAuth,
  type Auth,
} from 'firebase/auth';

import { getCadenceFirebaseApp } from './firebase-app';
import {
  firebaseAuthEmulatorUrl,
  firebasePublicConfig,
  isFirebaseConfigured,
  shouldUseAuthEmulator,
} from './firebase-config';

let authPromise: Promise<Auth> | null = null;

function alreadyInitialized(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    String((error as { code?: unknown }).code) === 'auth/already-initialized'
  );
}

function assertDurableSessionStorage(): void {
  const storage = (
    globalThis as typeof globalThis & {
      localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
    }
  ).localStorage;
  if (!storage) {
    throw Object.assign(new Error('Browser storage is unavailable.'), {
      code: 'auth/web-storage-unsupported',
    });
  }

  const probeKey = `__cadence_auth_probe_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  try {
    storage.setItem(probeKey, 'ok');
    if (storage.getItem(probeKey) !== 'ok') throw new Error('Storage did not persist.');
    storage.removeItem(probeKey);
  } catch {
    try {
      storage.removeItem(probeKey);
    } catch {
      // The actionable Firebase-style error below owns the public copy.
    }
    throw Object.assign(new Error('Browser storage is unavailable.'), {
      code: 'auth/web-storage-unsupported',
    });
  }
}

async function createFirebaseAuth(): Promise<Auth> {
  if (!isFirebaseConfigured) {
    throw Object.assign(new Error('Firebase public configuration is incomplete.'), {
      code: 'auth/configuration-not-found',
    });
  }

  assertDurableSessionStorage();

  const app = getCadenceFirebaseApp();
  let auth: Auth;

  try {
    auth = initializeAuth(app, {
      persistence: browserLocalPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch (error) {
    if (!alreadyInitialized(error)) throw error;
    auth = getAuth(app);
  }

  if (shouldUseAuthEmulator) {
    const marker = `__cadence_auth_emulator_${firebasePublicConfig.projectId}`;
    const globals = globalThis as typeof globalThis & Record<string, unknown>;
    if (!globals[marker]) {
      connectAuthEmulator(auth, firebaseAuthEmulatorUrl, { disableWarnings: true });
      globals[marker] = true;
    }
  }

  return auth;
}

export function getFirebaseAuth(): Promise<Auth> {
  authPromise ??= createFirebaseAuth().catch((error: unknown) => {
    authPromise = null;
    throw error;
  });
  return authPromise;
}
