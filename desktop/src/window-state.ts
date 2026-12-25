import { screen, type BrowserWindow, type Rectangle } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';

import { windowStateFile } from './paths';

export interface WindowState {
  bounds: Rectangle;
  maximized: boolean;
}

const DEFAULT_BOUNDS: Rectangle = { x: 0, y: 0, width: 1180, height: 780 };
export const MIN_WIDTH = 720;
export const MIN_HEIGHT = 560;

/**
 * Restores the previous window size and position, but only when it still lands
 * on a connected display — a window remembered from an unplugged second monitor
 * would otherwise open off-screen and look like a failed launch.
 */
export function loadWindowState(): WindowState {
  let stored: Partial<WindowState> | null = null;
  try {
    stored = JSON.parse(readFileSync(windowStateFile(), 'utf8')) as Partial<WindowState>;
  } catch {
    // No saved state yet.
  }

  const bounds = stored?.bounds;
  if (!isUsableBounds(bounds) || !isOnSomeDisplay(bounds)) {
    return { bounds: centered(DEFAULT_BOUNDS), maximized: stored?.maximized === true };
  }
  return { bounds, maximized: stored?.maximized === true };
}

/** Persists on every move/resize; unmaximized bounds are kept for restore. */
export function trackWindowState(window: BrowserWindow): void {
  let saveTimer: NodeJS.Timeout | null = null;

  const save = () => {
    if (window.isDestroyed()) return;
    const state: WindowState = {
      // getNormalBounds is the pre-maximize rectangle, which is what should be
      // restored when the user un-maximizes on the next launch.
      bounds: window.getNormalBounds(),
      maximized: window.isMaximized(),
    };
    try {
      writeFileSync(windowStateFile(), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    } catch {
      // Window geometry is a convenience; failing to store it is not an error.
    }
  };

  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  };

  window.on('resize', scheduleSave);
  window.on('move', scheduleSave);
  window.on('maximize', scheduleSave);
  window.on('unmaximize', scheduleSave);
  window.on('close', () => {
    if (saveTimer) clearTimeout(saveTimer);
    save();
  });
}

function isUsableBounds(bounds: Rectangle | undefined): bounds is Rectangle {
  return (
    !!bounds &&
    [bounds.x, bounds.y, bounds.width, bounds.height].every(
      (value) => typeof value === 'number' && Number.isFinite(value),
    ) &&
    bounds.width >= MIN_WIDTH &&
    bounds.height >= MIN_HEIGHT
  );
}

function isOnSomeDisplay(bounds: Rectangle): boolean {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    // A visible title bar is enough; exact containment is too strict for
    // windows the user deliberately hangs off a screen edge.
    return (
      bounds.x < area.x + area.width &&
      bounds.x + bounds.width > area.x &&
      bounds.y < area.y + area.height &&
      bounds.y + bounds.height > area.y
    );
  });
}

function centered(bounds: Rectangle): Rectangle {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
  };
}
