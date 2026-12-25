import { app } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Everything Cadence owns on disk lives under Electron's userData directory,
 * so uninstalling or resetting the app never reaches the user's own music.
 *
 *   <userData>/Music    app-owned copies of imported files ("managed" tracks)
 *   <userData>/artwork  content-addressed cover images
 *
 * Library folders the user adds are NOT under here — those are read in place
 * and never written to.
 */

export function musicDirectory(): string {
  return ensure(join(app.getPath('userData'), 'Music'));
}

export function artworkDirectory(): string {
  return ensure(join(app.getPath('userData'), 'artwork'));
}

export function libraryRootsFile(): string {
  return join(app.getPath('userData'), 'library-roots.json');
}

export function windowStateFile(): string {
  return join(app.getPath('userData'), 'window-state.json');
}

/**
 * The loopback port is persisted, and that is load-bearing rather than a
 * convenience: the renderer's SQLite database lives in OPFS, which is scoped to
 * the page's ORIGIN. `http://localhost:1234` and `http://localhost:5678` are
 * different origins, so a port that changed between launches would hand the
 * user a brand-new empty library every time they opened the app.
 */
export function serverPortFile(): string {
  return join(app.getPath('userData'), 'server-port.json');
}

/** Location of the staged Expo web export, in both dev and packaged layouts. */
export function rendererDirectory(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'renderer')
    : join(app.getAppPath(), 'renderer');
}

function ensure(directory: string): string {
  mkdirSync(directory, { recursive: true });
  return directory;
}
