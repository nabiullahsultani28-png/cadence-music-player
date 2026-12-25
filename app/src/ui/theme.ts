/**
 * Semantic themes built from raw tokens. Components read these slots via
 * useTheme() — never the palette directly — so artwork-derived accent
 * overrides and light/dark switching stay one-line concerns.
 */
import { palette, radius, space, type } from './tokens';

export interface ThemeColors {
  /** App canvas. */
  bg: string;
  /** Cards, rows, grouped lists. */
  surface: string;
  /** Elevated surfaces: sheets, menus, mini-player. */
  surfaceRaised: string;
  /** Pressed/selected fills. */
  surfaceActive: string;
  /** Hairlines and separators. */
  border: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentPressed: string;
  /** Text/icon color on accent fills. */
  onAccent: string;
  danger: string;
  success: string;
  /** Scrim behind sheets/overlays. */
  scrim: string;
}

export interface Theme {
  scheme: 'dark' | 'light';
  colors: ThemeColors;
  space: typeof space;
  radius: typeof radius;
  type: typeof type;
}

export const darkTheme: Theme = {
  scheme: 'dark',
  colors: {
    bg: palette.ink950,
    surface: palette.ink850,
    surfaceRaised: palette.ink800,
    surfaceActive: palette.ink700,
    border: 'rgba(255,255,255,0.08)',
    text: palette.ink50,
    textSecondary: palette.ink300,
    textTertiary: palette.ink300,
    accent: palette.coral500,
    accentPressed: palette.coral600,
    onAccent: palette.coralOn,
    danger: palette.red500,
    success: palette.green500,
    scrim: 'rgba(0,0,0,0.55)',
  },
  space,
  radius,
  type,
};

export const lightTheme: Theme = {
  scheme: 'light',
  colors: {
    bg: palette.ink50,
    surface: palette.white,
    surfaceRaised: palette.white,
    surfaceActive: palette.ink100,
    border: 'rgba(10,10,14,0.10)',
    text: palette.ink950,
    textSecondary: palette.ink600,
    textTertiary: palette.ink500,
    accent: palette.coral700,
    accentPressed: palette.coral800,
    onAccent: palette.white,
    danger: palette.red700,
    success: palette.green500,
    scrim: 'rgba(8,8,10,0.45)',
  },
  space,
  radius,
  type,
};
