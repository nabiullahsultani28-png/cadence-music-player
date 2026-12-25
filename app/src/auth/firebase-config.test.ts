import assert from 'node:assert/strict';
import test from 'node:test';

import {
  firebaseAppOptionsMatch,
  getMissingFirebaseConfigFields,
  isSafeAuthEmulatorConfiguration,
  type FirebasePublicConfig,
} from './firebase-config.ts';

const completeConfig: FirebasePublicConfig = {
  apiKey: 'public-api-key',
  authDomain: 'cadence.example.test',
  projectId: 'cadence-test',
  storageBucket: '',
  messagingSenderId: '',
  appId: 'web-app-id',
};

test('auth configuration requires the four Firebase identity fields', () => {
  assert.deepEqual(getMissingFirebaseConfigFields(completeConfig), []);
  assert.deepEqual(
    getMissingFirebaseConfigFields({ ...completeConfig, authDomain: '' }),
    ['authDomain'],
  );
});

test('storage and messaging configuration remain optional until sync is enabled', () => {
  assert.deepEqual(
    getMissingFirebaseConfigFields({
      ...completeConfig,
      storageBucket: '',
      messagingSenderId: '',
    }),
    [],
  );
});

test('an existing default Firebase app must match the account project', () => {
  assert.equal(firebaseAppOptionsMatch(completeConfig, completeConfig), true);
  assert.equal(
    firebaseAppOptionsMatch(
      { ...completeConfig, projectId: 'another-project' },
      completeConfig,
    ),
    false,
  );
});

test('auth emulator mode only accepts deliberate demo projects on loopback', () => {
  assert.equal(
    isSafeAuthEmulatorConfiguration({
      enabled: 'true',
      projectId: 'demo-cadence-local',
      url: 'http://127.0.0.1:9099',
    }),
    true,
  );
  assert.equal(
    isSafeAuthEmulatorConfiguration({
      enabled: 'true',
      projectId: 'demo-cadence-local',
      url: 'http://localhost:9099',
    }),
    true,
  );
});

test('auth emulator mode rejects production projects and remote endpoints', () => {
  assert.equal(
    isSafeAuthEmulatorConfiguration({
      enabled: 'true',
      projectId: 'cadence-production',
      url: 'http://127.0.0.1:9099',
    }),
    false,
  );
  assert.equal(
    isSafeAuthEmulatorConfiguration({
      enabled: 'true',
      projectId: 'demo-cadence-local',
      url: 'https://attacker.example/collect',
    }),
    false,
  );
  assert.equal(
    isSafeAuthEmulatorConfiguration({
      enabled: 'false',
      projectId: 'demo-cadence-local',
      url: 'http://127.0.0.1:9099',
    }),
    false,
  );
});
