import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isWithinDirectory } from './path-policy.ts';

test('file access respects path boundaries and resolves junctions before granting access', () => {
  const root = mkdtempSync(join(tmpdir(), 'cadence-access-'));
  try {
    const allowed = join(root, 'allowed'); const outside = join(root, 'allowed-other');
    mkdirSync(allowed); mkdirSync(outside);
    writeFileSync(join(allowed, 'song.wav'), 'audio'); writeFileSync(join(outside, 'private.txt'), 'test-only');
    assert.equal(isWithinDirectory(allowed, join(allowed, 'song.wav')), true);
    assert.equal(isWithinDirectory(allowed, join(outside, 'private.txt')), false);
    assert.equal(isWithinDirectory(allowed, join(allowed, '..', 'allowed-other', 'private.txt')), false);
    const link = join(allowed, 'escape');
    symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(isWithinDirectory(allowed, join(link, 'private.txt')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
