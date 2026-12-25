/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import type { QueueSnapshot } from '../core/types.ts';
import {
  cloneQueue,
  createEmptyQueue,
  nextIndex,
  normalizeQueue,
  previousIndex,
  withShuffle,
  withAvailableTracks,
} from './queue.ts';

function queue(overrides: Partial<QueueSnapshot> = {}): QueueSnapshot {
  return {
    entries: [
      { queueEntryId: 'a', trackId: 'track-a' },
      { queueEntryId: 'b', trackId: 'track-b' },
      { queueEntryId: 'c', trackId: 'track-c' },
    ],
    currentIndex: 1,
    shuffle: false,
    repeat: 'off',
    unshuffledEntryIds: null,
    ...overrides,
  };
}

test('empty queues use a stable idle shape', () => {
  assert.deepEqual(createEmptyQueue(), {
    entries: [],
    currentIndex: -1,
    shuffle: false,
    repeat: 'off',
    unshuffledEntryIds: null,
  });
});

test('normalization rejects duplicate entry ids and invalid current indexes', () => {
  assert.throws(
    () =>
      normalizeQueue(
        queue({
          entries: [
            { queueEntryId: 'same', trackId: 'track-a' },
            { queueEntryId: 'same', trackId: 'track-b' },
          ],
          currentIndex: 0,
        }),
      ),
    /unique queueEntryId/,
  );
  assert.throws(() => normalizeQueue(queue({ currentIndex: 9 })), /currentIndex/);
});

test('next and previous honor terminal and repeat-all behavior', () => {
  assert.equal(nextIndex(queue({ currentIndex: 2 })), null);
  assert.equal(nextIndex(queue({ currentIndex: 2, repeat: 'all' })), 0);
  assert.equal(previousIndex(queue({ currentIndex: 0 })), null);
  assert.equal(previousIndex(queue({ currentIndex: 0, repeat: 'all' })), 2);
});

test('shuffle keeps the active entry and unshuffle restores original order', () => {
  const original = queue();
  const shuffled = withShuffle(original, true);

  assert.equal(shuffled.entries[0]?.queueEntryId, 'b');
  assert.equal(shuffled.currentIndex, 0);
  assert.equal(shuffled.shuffle, true);
  assert.deepEqual(shuffled.unshuffledEntryIds, ['a', 'b', 'c']);
  assert.deepEqual(
    new Set(shuffled.entries.map((entry) => entry.queueEntryId)),
    new Set(['a', 'b', 'c']),
  );

  const restored = withShuffle(shuffled, false);
  assert.deepEqual(restored.entries.map((entry) => entry.queueEntryId), ['a', 'b', 'c']);
  assert.equal(restored.currentIndex, 1);
  assert.equal(restored.unshuffledEntryIds, null);
});

test('cloning isolates queue arrays and entries', () => {
  const original = queue();
  const cloned = cloneQueue(original);
  cloned.entries[0]!.trackId = 'changed';

  assert.equal(original.entries[0]?.trackId, 'track-a');
});

test('session pruning keeps a surviving active track and shuffle order', () => {
  const snapshot = queue();
  snapshot.currentIndex = 1;
  snapshot.shuffle = true;
  snapshot.unshuffledEntryIds = ['a', 'b', 'c'];

  const pruned = withAvailableTracks(snapshot, new Set(['track-b', 'track-c']));

  assert.deepEqual(pruned.entries.map((entry) => entry.trackId), ['track-b', 'track-c']);
  assert.equal(pruned.currentIndex, 0);
  assert.deepEqual(pruned.unshuffledEntryIds, ['b', 'c']);
});

test('session pruning chooses the nearest position when active track is gone', () => {
  const snapshot = queue();
  snapshot.currentIndex = 2;

  const pruned = withAvailableTracks(snapshot, new Set(['track-a', 'track-b']));

  assert.equal(pruned.currentIndex, 1);
  assert.equal(pruned.entries[pruned.currentIndex]?.trackId, 'track-b');
  assert.deepEqual(withAvailableTracks(snapshot, new Set()), createEmptyQueue());
});
