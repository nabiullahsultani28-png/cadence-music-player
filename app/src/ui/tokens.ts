/**
 * Design tokens — the only place raw design values live. Components consume
 * these through the Theme (see theme.ts), never hex/px literals directly.
 * Changes here are design-system changes.
 */
import { Easing } from 'react-native-reanimated';

/** Raw palette. Not exported from the barrel — semantic slots in theme.ts only. */
export const palette = {
  // Dark-first neutral ramp (slightly warm to flatter artwork).
  ink950: '#08080A',
  ink900: '#0E0E12',
  ink850: '#15151B',
  ink800: '#1C1C24',
  ink700: '#2A2A35',
  ink600: '#3B3B49',
  ink500: '#555566',
  ink400: '#6E6E80',
  ink300: '#9494A6',
  ink200: '#BFBFCC',
  ink100: '#E4E4EC',
  ink50: '#F5F5F8',
  white: '#FFFFFF',

  // Brand accent — warm coral; artwork-derived accents override at runtime.
  coral500: '#FF6B52',
  coral400: '#FF8A75',
  coral600: '#E5533B',
  coral700: '#BE3E2A',
  coral800: '#A33222',
  coralOn: '#1F0B07',

  red500: '#F4504B',
  red700: '#B42318',
  green500: '#3ECF8E',
} as const;

/** 4pt-based spacing scale. */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  x3l: 32,
  x4l: 40,
  x5l: 56,
} as const;

export const radius = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export interface TypeStyle {
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '500' | '600' | '700' | '800';
  letterSpacing?: number;
}

/** Type scale — system font, weights carry the hierarchy. */
export const type = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -0.4 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.3 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  body: { fontSize: 17, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  sub: { fontSize: 15, lineHeight: 20, fontWeight: '400' },
  subStrong: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: '600', letterSpacing: 0.3 },
} as const satisfies Record<string, TypeStyle>;

/**
 * Motion tokens. Durations in ms; springs are Reanimated withSpring configs.
 * Every animated component must honor reduced motion via useMotion() — which
 * zeroes durations and stiffens springs — rather than checking the OS setting
 * itself.
 */
export interface SpringConfig {
  damping: number;
  stiffness: number;
  mass: number;
}

export interface Motion {
  duration: { fast: number; base: number; slow: number; morph: number };
  easing: {
    standard: ReturnType<typeof Easing.bezier>;
    emphasized: ReturnType<typeof Easing.bezier>;
    exit: ReturnType<typeof Easing.bezier>;
  };
  spring: { gentle: SpringConfig; snappy: SpringConfig; bouncy: SpringConfig };
}

export const motion: Motion = {
  duration: {
    fast: 150,
    base: 250,
    slow: 400,
    /** Mini-player → full player morph. */
    morph: 550,
  },
  easing: {
    standard: Easing.bezier(0.2, 0, 0, 1),
    emphasized: Easing.bezier(0.3, 0, 0, 1),
    exit: Easing.bezier(0.4, 0, 1, 1),
  },
  spring: {
    gentle: { damping: 28, stiffness: 220, mass: 1 },
    snappy: { damping: 22, stiffness: 380, mass: 0.8 },
    bouncy: { damping: 14, stiffness: 300, mass: 0.9 },
  },
};

/** Layout breakpoint: at/above this width we render the sidebar shell (iPad/Mac). */
export const WIDE_BREAKPOINT = 768;

export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 } as const;
