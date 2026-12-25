/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import { parsePlaybackPreferences } from './playback-preferences.ts';

test('playback preferences restore valid values', () => {
  assert.deepEqual(parsePlaybackPreferences('{"volume":0.35,"muted":true}'), {
    volume: 0.35,
    muted: true,
  });
});

test('playback preferences recover from corrupt and out-of-range data', () => {
  assert.deepEqual(parsePlaybackPreferences('not-json'), { volume: 1, muted: false });
  assert.deepEqual(parsePlaybackPreferences('{"volume":8,"muted":"yes"}'), {
    volume: 1,
    muted: false,
  });
  assert.deepEqual(parsePlaybackPreferences('{"volume":-2,"muted":true}'), {
    volume: 0,
    muted: true,
  });
});
