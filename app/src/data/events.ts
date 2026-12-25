import type { Unsubscribe } from '@/core/contracts';
import type { LibraryChange } from '@/core/types';

export type LibraryChangeListener = (change: LibraryChange) => void;

/** In-process invalidation bus shared by all repositories of one data layer. */
export class LibraryChangeEmitter {
  private readonly listeners = new Set<LibraryChangeListener>();

  subscribe(listener: LibraryChangeListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(change: LibraryChange): void {
    // Snapshot so listeners that unsubscribe mid-emit cannot skip their peers.
    for (const listener of [...this.listeners]) {
      try {
        listener(change);
      } catch {
        // Repository writes are already committed; one UI observer must not
        // make the mutation look failed or prevent other observers refreshing.
      }
    }
  }
}
