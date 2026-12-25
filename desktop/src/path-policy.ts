import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export function canonicalPath(path: string): string { return realpathSync.native(resolve(path)); }
export function isWithinDirectory(directory: string, path: string): boolean {
  try {
    const base = canonicalPath(directory) + sep;
    const target = canonicalPath(path);
    return process.platform === 'win32' ? target.toLowerCase().startsWith(base.toLowerCase()) : target.startsWith(base);
  } catch { return false; }
}
