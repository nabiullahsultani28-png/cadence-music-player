import {
  getApps,
  initializeApp,
  type FirebaseApp,
} from 'firebase/app';

import {
  firebaseAppOptionsMatch,
  firebasePublicConfig,
} from './firebase-config';

/**
 * Preserve Firebase's default app name so existing persistence keys remain
 * stable, but never silently reuse a default app configured for another
 * project.
 */
export function getCadenceFirebaseApp(): FirebaseApp {
  const existing = getApps().find((candidate) => candidate.name === '[DEFAULT]');
  if (!existing) return initializeApp(firebasePublicConfig);

  if (!firebaseAppOptionsMatch(existing.options, firebasePublicConfig)) {
    throw Object.assign(
      new Error('The default Firebase app belongs to another project.'),
      { code: 'auth/configuration-mismatch' },
    );
  }
  return existing;
}
