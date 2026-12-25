export type NavigationDisposition = 'internal' | 'auth-popup' | 'external' | 'blocked';

const SAFE_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/**
 * Classifies a renderer-requested URL without touching Electron or the OS.
 * Only the app's exact loopback origin stays in the main window, configured
 * Firebase/Google HTTPS hosts may open as sandboxed auth popups, and a small
 * explicit protocol allowlist may leave the app through the system handler.
 */
export function classifyNavigationUrl(
  url: string,
  appOrigin: string,
  allowedPopupHosts: ReadonlySet<string>,
): NavigationDisposition {
  let parsed: URL;
  let parsedAppOrigin: URL;
  try {
    parsed = new URL(url);
    parsedAppOrigin = new URL(appOrigin);
  } catch {
    return 'blocked';
  }

  if (parsed.origin === parsedAppOrigin.origin) {
    return 'internal';
  }

  if (parsed.protocol === 'https:' && allowedPopupHosts.has(parsed.hostname)) {
    return 'auth-popup';
  }

  return SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol) ? 'external' : 'blocked';
}
