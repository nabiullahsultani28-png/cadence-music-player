/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import { requireMuted, requireVolume } from './volume.ts';

test('volume accepts the inclusive native range', () => {
  assert.equal(requireVolume(0), 0);
  assert.equal(requireVolume(0.42), 0.42);
  assert.equal(requireVolume(1), 1);
});

test('volume rejects invalid and non-finite values', () => {
  for (const value of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => requireVolume(value), /between 0 and 1/);
  }
});

test('mute state rejects non-boolean runtime values', () => {
  assert.equal(requireMuted(true), true);
  assert.equal(requireMuted(false), false);
  assert.throws(() => requireMuted('yes' as never), /must be a boolean/);
});
