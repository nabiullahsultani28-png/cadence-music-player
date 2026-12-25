import { Menu, Tray, app, nativeImage, type BrowserWindow } from 'electron';
import { join } from 'node:path';

export interface NowPlaying {
  playing: boolean;
  title: string | null;
  artist: string | null;
}

const IDLE: NowPlaying = { playing: false, title: null, artist: null };

/**
 * Tray presence with transport controls, so playback stays reachable while the
 * window is minimised. Labels track the current track, which also makes the
 * tray a quick "what is this song?" affordance.
 */
export class CadenceTray {
  private tray: Tray | null = null;
  private nowPlaying: NowPlaying = IDLE;

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly sendMediaKey: (key: string) => void,
  ) {}

  create(): void {
    if (this.tray) {
      return;
    }
    const icon = trayIcon();
    if (!icon) {
      // A missing icon must not stop the app from launching.
      return;
    }
    this.tray = new Tray(icon);
    this.tray.on('double-click', () => this.showWindow());
    this.render();
  }

  update(nowPlaying: NowPlaying): void {
    this.nowPlaying = nowPlaying;
    this.render();

    const window = this.getWindow();
    if (window && !window.isDestroyed()) {
      window.setTitle(windowTitle(nowPlaying));
    }
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }

  private render(): void {
    if (!this.tray) {
      return;
    }
    const { playing, title, artist } = this.nowPlaying;
    const label = title ? (artist ? `${title} — ${artist}` : title) : 'Nothing playing';

    this.tray.setToolTip(title ? `Cadence · ${label}` : 'Cadence');
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label, enabled: false },
        { type: 'separator' },
        {
          label: playing ? 'Pause' : 'Play',
          enabled: title !== null,
          click: () => this.sendMediaKey('playpause'),
        },
        {
          label: 'Next track',
          enabled: title !== null,
          click: () => this.sendMediaKey('next'),
        },
        {
          label: 'Previous track',
          enabled: title !== null,
          click: () => this.sendMediaKey('previous'),
        },
        { type: 'separator' },
        { label: 'Show Cadence', click: () => this.showWindow() },
        { label: 'Quit Cadence', click: () => app.quit() },
      ]),
    );
  }

  private showWindow(): void {
    const window = this.getWindow();
    if (!window || window.isDestroyed()) {
      return;
    }
    if (window.isMinimized()) {
      window.restore();
    }
    window.show();
    window.focus();
  }
}

export function windowTitle(nowPlaying: NowPlaying): string {
  if (!nowPlaying.title) {
    return 'Cadence';
  }
  const track = nowPlaying.artist
    ? `${nowPlaying.title} — ${nowPlaying.artist}`
    : nowPlaying.title;
  return `${nowPlaying.playing ? '▶ ' : ''}${track} · Cadence`;
}

function trayIcon() {
  const source = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'resources', 'icon.png');
  const image = nativeImage.createFromPath(source);
  if (image.isEmpty()) {
    return null;
  }
  // The source art is 1254px; the tray needs a status-bar-sized image.
  return image.resize({ width: 16, height: 16 });
}
