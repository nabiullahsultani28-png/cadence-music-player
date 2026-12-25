import test from 'node:test';
import assert from 'node:assert/strict';
import { supportsDownloads } from './download-support.ts';

test('downloads are app-only, including the Electron web renderer', () => {
  assert.equal(supportsDownloads('web', false), false);
  assert.equal(supportsDownloads('web', true), true);
  assert.equal(supportsDownloads('android', false), true);
  assert.equal(supportsDownloads('ios', false), true);
});
