export interface ManagedContentIdentity {
  contentKey: string | null;
  legacyKey: string | null;
  hash: string | null;
}

/** Builds a stable key from already-read file metadata; platform-free for tests. */
export function identityForFileMetadata(
  filename: string,
  size: number,
  md5: string | null,
): ManagedContentIdentity {
  if (!Number.isFinite(size) || size <= 0) {
    return { contentKey: null, legacyKey: null, hash: null };
  }

  const exactSize = Math.trunc(size);
  const legacyKey = `${filename.toLowerCase()}|${exactSize}`;
  const hash = md5?.trim().toLowerCase() || null;
  return hash
    ? { contentKey: `${hash.includes(':') ? hash : `md5:${hash}`}|${exactSize}`, legacyKey, hash }
    : { contentKey: legacyKey, legacyKey: null, hash: null };
}
