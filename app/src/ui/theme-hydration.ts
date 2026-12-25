import type { ColorSchemeName } from 'react-native';

export type ResolvedColorScheme = 'dark' | 'light';

/**
 * Static web output must render the same scheme on the server and during the
 * browser's first hydration pass. The browser preference is adopted only
 * after React switches from its server snapshot to the client snapshot.
 */
export function resolveHydratedColorScheme(
  scheme: ColorSchemeName | null | undefined,
  hydrated: boolean,
): ResolvedColorScheme {
  return hydrated && scheme === 'light' ? 'light' : 'dark';
}
