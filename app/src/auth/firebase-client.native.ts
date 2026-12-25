import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FirebaseAuth from 'firebase/auth';

import { getCadenceFirebaseApp } from './firebase-app';
import {
  firebaseAuthEmulatorUrl,
  firebasePublicConfig,
  isFirebaseConfigured,
  shouldUseAuthEmulator,
} from './firebase-config';

type NativeFirebaseAuthModule = typeof FirebaseAuth & {
  getReactNativePersistence: (
    storage: typeof AsyncStorage,
  ) => FirebaseAuth.Persistence;
};

const nativeFirebaseAuth = FirebaseAuth as NativeFirebaseAuthModule;
let authPromise: Promise<FirebaseAuth.Auth> | null = null;

function alreadyInitialized(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    String((error as { code?: unknown }).code) === 'auth/already-initialized'
  );
}

async function createFirebaseAuth(): Promise<FirebaseAuth.Auth> {
  if (!isFirebaseConfigured) {
    throw Object.assign(new Error('Firebase public configuration is incomplete.'), {
      code: 'auth/configuration-not-found',
    });
  }

  const app = getCadenceFirebaseApp();
  let auth: FirebaseAuth.Auth;

  try {
    auth = FirebaseAuth.initializeAuth(app, {
      persistence: nativeFirebaseAuth.getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    if (!alreadyInitialized(error)) throw error;
    auth = FirebaseAuth.getAuth(app);
  }

  if (shouldUseAuthEmulator) {
    const marker = `__cadence_auth_emulator_${firebasePublicConfig.projectId}`;
    const globals = globalThis as typeof globalThis & Record<string, unknown>;
    if (!globals[marker]) {
      FirebaseAuth.connectAuthEmulator(auth, firebaseAuthEmulatorUrl, {
        disableWarnings: true,
      });
      globals[marker] = true;
    }
  }

  return auth;
}

export function getFirebaseAuth(): Promise<FirebaseAuth.Auth> {
  authPromise ??= createFirebaseAuth().catch((error: unknown) => {
    authPromise = null;
    throw error;
  });
  return authPromise;
}
