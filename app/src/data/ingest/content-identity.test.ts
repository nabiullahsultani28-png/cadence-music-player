import assert from 'node:assert/strict';
import test from 'node:test';

import { identityForFileMetadata } from './content-identity.ts';

test('hashed identities preserve a legacy migration key', () => {
  assert.deepEqual(identityForFileMetadata('Song.MP3', 1024.9, 'ABCDEF'), {
    contentKey: 'md5:abcdef|1024',
    legacyKey: 'song.mp3|1024',
    hash: 'abcdef',
  });
});

test('unhashable files fall back to name and exact byte size', () => {
  assert.deepEqual(identityForFileMetadata('track.flac', 4096, null), {
    contentKey: 'track.flac|4096',
    legacyKey: null,
    hash: null,
  });
});

test('empty hashes are treated as unavailable', () => {
  assert.equal(identityForFileMetadata('track.m4a', 12, '  ').contentKey, 'track.m4a|12');
});

test('invalid file sizes cannot produce an identity', () => {
  for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(identityForFileMetadata('bad.mp3', size, 'abc'), {
      contentKey: null,
      legacyKey: null,
      hash: null,
    });
  }
});
