import {
  BrowserWindow,
  Menu,
  app,
  dialog,
  globalShortcut,
  ipcMain,
  shell,
  type MenuItemConstructorOptions,
} from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { grantAudioPaths, pickAudioFiles, registerFileHandlers } from './ipc/files';
import { registerMetadataHandlers } from './ipc/metadata';
import { configureTrustedIpc, assertTrustedSender } from './ipc/trusted-ipc';
import { registerCatalogDownloadHandlers } from './ipc/catalog-downloads';
import { addLibraryRoot } from './library-roots';
import { classifyNavigationUrl } from './navigation-policy';
import { musicDirectory, rendererDirectory } from './paths';
import { startCadenceServer, type CadenceServer } from './server';
import { runSmoke, smokeOptionsFromArgv, smokeProfileFromArgv } from './smoke';
import { CadenceTray, type NowPlaying } from './tray';
import { MIN_HEIGHT, MIN_WIDTH, loadWindowState, trackWindowState } from './window-state';

const smoke = smokeOptionsFromArgv(process.argv);
const smokeProfile = smokeProfileFromArgv(process.argv);
if (smokeProfile) {
  // Self-checks run against a throwaway profile so they never touch the real
  // library database, window geometry or music folders.
  app.setPath('userData', smokeProfile);
}

let mainWindow: BrowserWindow | null = null;
let server: CadenceServer | null = null;
let tray: CadenceTray | null = null;
let pendingOpenUris: string[] = [];

const getWindow = () => mainWindow;

/**
 * Cadence Desktop.
 *
 * The renderer is the mobile app's own Expo web export, unmodified. This
 * process supplies the three things the web target cannot have — a real
 * filesystem, a tag reader, and OS integration — and serves the bundle from a
 * loopback origin so the SQLite WASM layer gets the cross-origin isolation it
 * requires and Firebase sees its already-authorized `localhost` domain.
 */

if (smoke) {
  // A self-check must be able to run alongside a normally-launched Cadence.
  app.whenReady().then(bootstrap).catch(handleFatal);
} else if (!app.requestSingleInstanceLock()) {
  // A second launch hands its files to the running instance and exits.
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    queueOpenUris(grantAudioPaths(filePathsFromArgv(argv)));
    focusMainWindow();
  });

  // macOS "Open with"; Windows/Linux deliver files through argv instead.
  app.on('open-file', (event, path) => {
    event.preventDefault();
    queueOpenUris(grantAudioPaths([path]));
    focusMainWindow();
  });

  app.whenReady().then(bootstrap).catch(handleFatal);
}

async function bootstrap(): Promise<void> {
  server = await startCadenceServer();
  configureTrustedIpc(getWindow, serverOrigin);

  registerFileHandlers(getWindow);
  registerCatalogDownloadHandlers(getWindow);
  registerMetadataHandlers();
  registerShellHandlers();

  if (smoke?.libraryRoot) {
    addLibraryRoot(smoke.libraryRoot);
  }

  tray = new CadenceTray(getWindow, sendMediaKey);
  tray.create();

  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate()));
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}

function createWindow(): void {
  const state = loadWindowState();

  mainWindow = new BrowserWindow({
    ...state.bounds,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: 'Cadence',
    // Matches the app's own dark surface so launch has no white flash.
    backgroundColor: '#08080A',
    autoHideMenuBar: true,
    icon: iconPath(),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      // The renderer is our own bundle served over loopback http; no remote
      // content is ever loaded into it.
      allowRunningInsecureContent: false,
    },
  });

  if (state.maximized) {
    mainWindow.maximize();
  }
  trackWindowState(mainWindow);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    flushPendingOpenUris();
    if (smoke && mainWindow) {
      void runSmoke(mainWindow, smoke);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Hardware media keys reach us directly while the app has focus. When it does
  // not, Chromium's media session (which expo-audio already populates) keeps
  // serving the OS transport controls, so we deliberately release the keys
  // rather than holding them away from whatever the user brings forward.
  mainWindow.on('focus', registerMediaKeys);
  mainWindow.on('blur', () => globalShortcut.unregisterAll());

  hardenNavigation(mainWindow);

  void mainWindow.loadURL(`${serverOrigin()}/`);
}

/**
 * The renderer may only ever talk to its own loopback origin. Sign-in popups
 * are the single exception, and only for the Firebase/Google domains this
 * build is actually configured against.
 */
function hardenNavigation(window: BrowserWindow): void {
  const appOrigin = serverOrigin();
  const allowedPopupHosts = new Set(
    ['accounts.google.com', 'apis.google.com', firebaseAuthDomain()].filter(
      (host): host is string => Boolean(host),
    ),
  );

  window.webContents.setWindowOpenHandler(({ url }) => {
    const disposition = classifyNavigationUrl(url, appOrigin, allowedPopupHosts);
    if (disposition === 'internal') {
      return { action: 'allow' };
    }
    if (disposition === 'auth-popup') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          // A sign-in popup must not inherit the app's privileges.
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
        },
      };
    }
    if (disposition === 'external') {
      openExternalUrl(url);
    }
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    const disposition = classifyNavigationUrl(url, appOrigin, allowedPopupHosts);
    if (disposition === 'internal') {
      return;
    }
    event.preventDefault();
    if (disposition === 'external' || disposition === 'auth-popup') {
      openExternalUrl(url);
    }
  });

  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    // A local music player needs none of the powerful web permissions —
    // camera, microphone, geolocation and notifications are all refused.
    callback(false);
  });
}

function openExternalUrl(url: string): void {
  void shell.openExternal(url).catch((error: unknown) => {
    console.error('[cadence] failed to open external URL:', error);
  });
}

/**
 * The Firebase web app identity is written into the export by the mobile
 * project's `prepare-web-output.mjs`, so the popup allowlist always matches the
 * build actually being served instead of a hardcoded guess.
 */
function firebaseAuthDomain(): string | null {
  try {
    const config = JSON.parse(
      readFileSync(join(rendererDirectory(), '.auth-build-config.json'), 'utf8'),
    ) as { firebase?: { authDomain?: unknown } };
    const authDomain = config.firebase?.authDomain;
    return typeof authDomain === 'string' && authDomain.trim() ? authDomain.trim() : null;
  } catch {
    return null;
  }
}

function registerShellHandlers(): void {
  // Synchronous so the preload can expose the origin before the page's first
  // script runs — media URLs are needed during the very first render.
  ipcMain.on('shell:bootstrap', (event) => {
    try { assertTrustedSender(event); } catch { event.returnValue = null; return; }
    event.returnValue = {
      appVersion: app.getVersion(),
      osPlatform: process.platform,
      media: { origin: serverOrigin(), token: server?.token ?? '' },
    };
  });

  ipcMain.on('shell:nowPlaying', (_event, nowPlaying: NowPlaying) => {
    try { assertTrustedSender(_event); } catch { return; }
    tray?.update({
      playing: Boolean(nowPlaying?.playing),
      title: nullableString(nowPlaying?.title),
      artist: nullableString(nowPlaying?.artist),
    });
  });
}

function registerMediaKeys(): void {
  const bindings: Record<string, string> = {
    MediaPlayPause: 'playpause',
    MediaNextTrack: 'next',
    MediaPreviousTrack: 'previous',
    MediaStop: 'stop',
  };
  for (const [accelerator, key] of Object.entries(bindings)) {
    try {
      globalShortcut.register(accelerator, () => sendMediaKey(key));
    } catch {
      // Another app may already own the key; the media session still works.
    }
  }
}

function sendMediaKey(key: string): void {
  mainWindow?.webContents.send('shell:mediaKey', key);
}

function menuTemplate(): MenuItemConstructorOptions[] {
  return [
    {
      label: 'File',
      submenu: [
        {
          label: 'Import Files…',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            void pickAudioFiles(mainWindow)
              .then(queueOpenUris)
              .catch(() => {
                // A cancelled or failed dialog simply imports nothing.
              });
          },
        },
        {
          label: 'Open Cadence Music Folder',
          click: () => {
            void shell.openPath(musicDirectory());
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Playback',
      submenu: [
        {
          label: 'Play/Pause',
          accelerator: 'CmdOrCtrl+P',
          click: () => sendMediaKey('playpause'),
        },
        { label: 'Next Track', accelerator: 'CmdOrCtrl+Right', click: () => sendMediaKey('next') },
        {
          label: 'Previous Track',
          accelerator: 'CmdOrCtrl+Left',
          click: () => sendMediaKey('previous'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
}

function filePathsFromArgv(argv: string[]): string[] {
  // Skip the executable and any Chromium/Electron switches.
  return argv.slice(app.isPackaged ? 1 : 2).filter((value) => !value.startsWith('-'));
}

function queueOpenUris(uris: string[]): void {
  if (uris.length === 0) {
    return;
  }
  pendingOpenUris = [...pendingOpenUris, ...uris];
  flushPendingOpenUris();
}

function flushPendingOpenUris(): void {
  if (pendingOpenUris.length === 0 || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  const uris = pendingOpenUris;
  pendingOpenUris = [];
  mainWindow.webContents.send('shell:openFiles', uris);
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function serverOrigin(): string {
  if (!server) {
    throw new Error('The Cadence server has not started yet.');
  }
  return server.origin;
}

function iconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'resources', 'icon.png');
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function handleFatal(error: unknown): void {
  console.error('[cadence] failed to start:', error);
  // A taken port is the one startup failure a user can actually act on, and
  // silently picking a different one would open an empty library.
  if ((error as NodeJS.ErrnoException)?.code === 'CADENCE_PORT_IN_USE') {
    dialog.showErrorBox('Cadence cannot start', (error as Error).message);
  }
  app.quit();
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
  void server?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
