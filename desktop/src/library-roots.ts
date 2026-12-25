import { readFileSync, writeFileSync } from 'node:fs';

import { libraryRootsFile } from './paths';
import { referenceIdFor, toDirectoryUri, toOsPath } from './uri';

/**
 * The folders the user has added to their library, stored as directory URIs
 * (always trailing-slash) so containment tests are plain prefix comparisons.
 */

let cached: string[] | null = null;

export function getLibraryRoots(): string[] {
  if (cached) {
    return cached;
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(libraryRootsFile(), 'utf8'));
    cached = Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    // A missing or unreadable file simply means "no folders added yet".
    cached = [];
  }
  return cached;
}

export function addLibraryRoot(rootUri: string): string[] {
  const normalized = toDirectoryUri(toOsPath(rootUri));
  const existing = getLibraryRoots();

  // Adding a folder already inside a tracked root would scan it twice; adding
  // a parent of tracked roots should absorb them into the single new root.
  if (existing.some((root) => contains(root, normalized))) {
    return existing;
  }
  const next = [
    ...existing.filter((root) => !contains(normalized, root)),
    normalized,
  ].sort();
  return save(next);
}

export function removeLibraryRoot(rootUri: string): string[] {
  const normalized = toDirectoryUri(toOsPath(rootUri));
  return save(getLibraryRoots().filter((root) => root !== normalized));
}

/** True when `fileUri` sits inside any registered library root. */
export function isInsideLibraryRoot(fileUri: string): boolean {
  const id = referenceIdFor(fileUri);
  return getLibraryRoots().some((root) => id.startsWith(referenceIdFor(root)));
}

function contains(parent: string, child: string): boolean {
  return referenceIdFor(child).startsWith(referenceIdFor(parent));
}

function save(roots: string[]): string[] {
  cached = roots;
  writeFileSync(libraryRootsFile(), `${JSON.stringify(roots, null, 2)}\n`, 'utf8');
  return roots;
}
