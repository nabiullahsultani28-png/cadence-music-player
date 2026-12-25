import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { rendererDirectory } from './paths';

export type HeaderMap = Record<string, string>;

export interface DocumentHeaderRules {
  /**
   * Music routes. Cross-origin isolation is REQUIRED here: expo-sqlite's web
   * build runs wa-sqlite in a worker over SharedArrayBuffer, which the browser
   * only exposes to a cross-origin-isolated document. Without these two headers
   * the library database never opens.
   */
  default: HeaderMap;
  /**
   * The account route. `require-corp` breaks the Firebase sign-in popup, so
   * that one document relaxes isolation exactly the way Firebase Hosting does.
   */
  account: HeaderMap;
  immutableCacheControl: string;
}

const FALLBACK: DocumentHeaderRules = {
  default: {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'public, max-age=0, must-revalidate',
  },
  account: {
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Embedder-Policy': 'unsafe-none',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'public, max-age=0, must-revalidate',
  },
  immutableCacheControl: 'public, max-age=31536000, immutable',
};

let cached: DocumentHeaderRules | null = null;

/**
 * Header rules extracted from the mobile project's `firebase.json` at build
 * time (see scripts/build-renderer.mjs), so the desktop shell and Firebase
 * Hosting cannot drift apart. The fallback matches the committed hosting
 * config and keeps the app bootable if the file is ever missing.
 */
export function documentHeaderRules(): DocumentHeaderRules {
  if (cached) {
    return cached;
  }
  try {
    const raw: unknown = JSON.parse(
      readFileSync(join(rendererDirectory(), '.desktop-headers.json'), 'utf8'),
    );
    cached = isRules(raw) ? raw : FALLBACK;
  } catch {
    cached = FALLBACK;
  }
  return cached;
}

/** True once the served document opts into cross-origin isolation. */
export function isIsolatedDocument(headers: HeaderMap): boolean {
  return (
    headers['Cross-Origin-Opener-Policy'] === 'same-origin' &&
    headers['Cross-Origin-Embedder-Policy'] === 'require-corp'
  );
}

function isRules(value: unknown): value is DocumentHeaderRules {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<DocumentHeaderRules>;
  return (
    isHeaderMap(candidate.default) &&
    isHeaderMap(candidate.account) &&
    typeof candidate.immutableCacheControl === 'string'
  );
}

function isHeaderMap(value: unknown): value is HeaderMap {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}
