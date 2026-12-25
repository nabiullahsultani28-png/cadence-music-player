import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

import { motion, type Motion } from './tokens';
import { darkTheme, lightTheme, type Theme } from './theme';
import { resolveHydratedColorScheme } from './theme-hydration';

const ThemeContext = createContext<Theme>(darkTheme);
const ReducedMotionContext = createContext(false);
const subscribeToHydration = () => () => {};
const getClientHydrationSnapshot = () => true;
const getServerHydrationSnapshot = () => false;

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  );
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReducedMotion(enabled);
      })
      .catch(() => {
        // Some web runtimes do not expose the preference API; keep motion on.
      });
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReducedMotion,
    );
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  // Static web rendering has no reliable color-scheme value. Keep the server
  // and first client render deterministic, then adopt the browser preference
  // after hydration. Native does not SSR, so it can use the scheme at once.
  const resolvedScheme = resolveHydratedColorScheme(scheme, hydrated);
  const theme = resolvedScheme === 'light' ? lightTheme : darkTheme;
  return (
    <ThemeContext.Provider value={theme}>
      <ReducedMotionContext.Provider value={reducedMotion}>
        {children}
      </ReducedMotionContext.Provider>
    </ThemeContext.Provider>
  );
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

export function useReducedMotion(): boolean {
  return useContext(ReducedMotionContext);
}

/**
 * Motion tokens pre-adjusted for the reduce-motion setting: durations collapse
 * to 0 and springs become critically damped, so call sites animate normally
 * without checking the flag themselves.
 */
export function useMotion(): Motion {
  const reduced = useReducedMotion();
  return useMemo(() => {
    if (!reduced) return motion;
    return {
      ...motion,
      duration: { fast: 0, base: 0, slow: 0, morph: 0 },
      spring: {
        gentle: { damping: 500, stiffness: 1000, mass: 1 },
        snappy: { damping: 500, stiffness: 1000, mass: 1 },
        bouncy: { damping: 500, stiffness: 1000, mass: 1 },
      },
    };
  }, [reduced]);
}
