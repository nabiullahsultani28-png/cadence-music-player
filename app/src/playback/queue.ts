import type { QueueSnapshot, RepeatMode } from '@/core/types';

export function createEmptyQueue(): QueueSnapshot {
  return {
    entries: [],
    currentIndex: -1,
    shuffle: false,
    repeat: 'off',
    unshuffledEntryIds: null,
  };
}

export function cloneQueue(queue: QueueSnapshot): QueueSnapshot {
  return {
    ...queue,
    entries: queue.entries.map((entry) => ({ ...entry })),
    unshuffledEntryIds: queue.unshuffledEntryIds
      ? [...queue.unshuffledEntryIds]
      : null,
  };
}

/** Makes an external queue safe for a controller to own. */
export function normalizeQueue(queue: QueueSnapshot): QueueSnapshot {
  const normalized = cloneQueue(queue);
  const entryIds = new Set(normalized.entries.map((entry) => entry.queueEntryId));

  if (entryIds.size !== normalized.entries.length) {
    throw new Error('Queue entries must have unique queueEntryId values.');
  }

  if (normalized.entries.length === 0) {
    return createEmptyQueue();
  }

  if (
    !Number.isInteger(normalized.currentIndex) ||
    normalized.currentIndex < 0 ||
    normalized.currentIndex >= normalized.entries.length
  ) {
    throw new Error('Queue currentIndex must point to an entry when the queue is non-empty.');
  }

  if (!normalized.shuffle) {
    normalized.unshuffledEntryIds = null;
  } else if (!normalized.unshuffledEntryIds) {
    normalized.unshuffledEntryIds = normalized.entries.map(
      (entry) => entry.queueEntryId,
    );
  }

  return normalized;
}

export function trackIdAt(queue: QueueSnapshot, index = queue.currentIndex): string | null {
  return queue.entries[index]?.trackId ?? null;
}

/**
 * Removes unavailable library items while retaining as much queue intent as
 * possible. The active entry stays active when it survives; otherwise the
 * closest remaining position is selected. Useful when restoring a session
 * after tracks were removed outside the player.
 */
export function withAvailableTracks(
  queue: QueueSnapshot,
  availableTrackIds: ReadonlySet<string>,
): QueueSnapshot {
  const current = normalizeQueue(queue);
  if (current.entries.length === 0) return current;

  const activeEntryId = current.entries[current.currentIndex]?.queueEntryId ?? null;
  const entries = current.entries.filter((entry) => availableTrackIds.has(entry.trackId));
  if (entries.length === 0) return createEmptyQueue();

  const survivingActiveIndex = activeEntryId
    ? entries.findIndex((entry) => entry.queueEntryId === activeEntryId)
    : -1;
  const currentIndex =
    survivingActiveIndex >= 0
      ? survivingActiveIndex
      : Math.min(current.currentIndex, entries.length - 1);
  const survivingEntryIds = new Set(entries.map((entry) => entry.queueEntryId));
  const filteredUnshuffled = current.unshuffledEntryIds?.filter((entryId) =>
    survivingEntryIds.has(entryId),
  );

  return normalizeQueue({
    ...current,
    entries,
    currentIndex,
    unshuffledEntryIds:
      filteredUnshuffled?.length === entries.length
        ? filteredUnshuffled
        : entries.map((entry) => entry.queueEntryId),
  });
}

export function nextIndex(queue: QueueSnapshot): number | null {
  if (queue.currentIndex < 0 || queue.entries.length === 0) {
    return null;
  }

  const candidate = queue.currentIndex + 1;
  if (candidate < queue.entries.length) {
    return candidate;
  }

  return queue.repeat === 'all' ? 0 : null;
}

export function previousIndex(queue: QueueSnapshot): number | null {
  if (queue.currentIndex < 0 || queue.entries.length === 0) {
    return null;
  }

  const candidate = queue.currentIndex - 1;
  if (candidate >= 0) {
    return candidate;
  }

  return queue.repeat === 'all' ? queue.entries.length - 1 : null;
}

export function transportAvailability(queue: QueueSnapshot): { previous: boolean; next: boolean } {
  return { previous: queue.currentIndex >= 0 && queue.entries.length > 0, next: nextIndex(queue) !== null };
}

export function queueLoopMode(repeat: RepeatMode): 'none' | 'single' | 'all' {
  switch (repeat) {
    case 'one':
      return 'single';
    case 'all':
      return 'all';
    default:
      return 'none';
  }
}

/** Keeps the active entry fixed while shuffling the remainder of the queue. */
export function withShuffle(queue: QueueSnapshot, enabled: boolean): QueueSnapshot {
  const current = normalizeQueue(queue);

  if (current.entries.length === 0 || current.shuffle === enabled) {
    return current;
  }

  const activeEntry = current.entries[current.currentIndex];
  if (!activeEntry) {
    return current;
  }

  if (enabled) {
    const remaining = current.entries.filter(
      (entry) => entry.queueEntryId !== activeEntry.queueEntryId,
    );
    shuffleInPlace(remaining);

    return {
      ...current,
      entries: [activeEntry, ...remaining],
      currentIndex: 0,
      shuffle: true,
      unshuffledEntryIds: current.entries.map((entry) => entry.queueEntryId),
    };
  }

  const entriesById = new Map(
    current.entries.map((entry) => [entry.queueEntryId, entry]),
  );
  const orderedEntries = (current.unshuffledEntryIds ?? current.entries.map((entry) => entry.queueEntryId))
    .map((entryId) => entriesById.get(entryId))
    .filter((entry): entry is QueueSnapshot['entries'][number] => Boolean(entry));

  return {
    ...current,
    entries: orderedEntries,
    currentIndex: orderedEntries.findIndex(
      (entry) => entry.queueEntryId === activeEntry.queueEntryId,
    ),
    shuffle: false,
    unshuffledEntryIds: null,
  };
}

function shuffleInPlace<T>(values: T[]): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [values[index], values[swapIndex]] = [values[swapIndex]!, values[index]!];
  }
}
