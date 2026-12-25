import { app, type BrowserWindow } from 'electron';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { grantAudioPaths } from './ipc/files';
import { requestLog } from './server';
import { toOsPath } from './uri';

/**
 * Headless self-check for the desktop shell.
 *
 * Run with `--smoke`; add `--smoke-root=<file-uri>` to exercise a real folder
 * scan. It drives the actual UI (clicking the same buttons a user would) and
 * prints a JSON report, so the desktop build can be verified end to end without
 * a human watching the window.
 *
 * This exists because the pieces it checks are exactly the ones that cannot be
 * covered by unit tests: cross-origin isolation, the preload bridge, the media
 * route, ingestion through IPC, and audio actually starting.
 */

export interface SmokeOptions {
  libraryRoot: string | null;
  screenshotDirectory: string | null;
}

export function smokeOptionsFromArgv(argv: string[]): SmokeOptions | null {
  if (!argv.includes('--smoke')) {
    return null;
  }
  const valueOf = (flag: string) => {
    const arg = argv.find((value) => value.startsWith(`${flag}=`));
    return arg ? arg.slice(flag.length + 1) : null;
  };
  return {
    libraryRoot: valueOf('--smoke-root'),
    screenshotDirectory: valueOf('--smoke-screenshots'),
  };
}

export function smokeProfileFromArgv(argv: string[]): string | null {
  const arg = argv.find((value) => value.startsWith('--smoke-profile='));
  return arg ? arg.slice('--smoke-profile='.length) : null;
}

export async function runSmoke(
  window: BrowserWindow,
  options: SmokeOptions,
): Promise<void> {
  const report: Record<string, unknown> = {};
  let failure: string | null = null;

  // Production exports hide boot errors from the UI, so the console is the only
  // place the real cause appears.
  const consoleMessages: string[] = [];
  window.webContents.on('console-message', (event) => {
    consoleMessages.push(`[${event.level}] ${event.message}`);
  });
  attachWorkerDiagnostics(window, consoleMessages);

  try {
    // Probed before the wait so a failed boot still reports its environment.
    await waitFor(window, `document.readyState !== 'loading'`, 30_000, 'document load');
    report.environment = await evaluate(window, `({
      crossOriginIsolated: globalThis.crossOriginIsolated === true,
      sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
      offlineAudioContext: typeof OfflineAudioContext === 'function',
      bridge: !!globalThis.cadenceDesktop,
      mediaOrigin: globalThis.cadenceDesktop?.media?.origin ?? null,
      hasMediaToken: !!globalThis.cadenceDesktop?.media?.token,
      opfs: typeof navigator.storage?.getDirectory === 'function',
      secureContext: globalThis.isSecureContext === true
    })`);

    await waitFor(
      window,
      `!!document.querySelector('[aria-label="Import files"]')`,
      45_000,
      'library screen',
    );

    // Reported on every run: on a reused profile this is what proves the OPFS
    // database survived the restart.
    report.library = await evaluate(
      window,
      `({
        trackCount: ${trackCountExpression},
        hasLibraryFolders: !!document.querySelector('[aria-label="Rescan folders"]')
      })`,
    );

    if (options.libraryRoot) {
      report.scan = await runScan(window, options.libraryRoot);
      report.mediaRoute = await checkMediaRoute(window, options.libraryRoot);
      report.decode = await checkDecode(window, options.libraryRoot);
      await capture(window, options, 'library');
      // checkPlayback leaves Now Playing open, so capture after it.
      report.playback = await checkPlayback(window);
      await capture(window, options, 'now-playing');
      await captureAtSize(window, options, 'now-playing-phone', 390, 844);
      report.managedImport = await checkManagedImport(window, options.libraryRoot);
      report.reconcile = await checkReconcile(window, options.libraryRoot);
      await capturePrimaryScreens(window, options);
    }

  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    try {
      report.pageText = await evaluate(window, `document.body.innerText.slice(0, 1200)`);
    } catch {
      report.pageText = '<unavailable>';
    }
  }

  report.ok = failure === null;
  if (failure) {
    report.failure = failure;
    report.console = consoleMessages.slice(-25);
    report.requests = requestLog;
  }

  process.stdout.write(`\n===CADENCE_SMOKE_REPORT===\n${JSON.stringify(report, null, 2)}\n===END===\n`);
  app.exit(failure ? 1 : 0);
}

/** Clicks Rescan folders and waits for the batch to finish, then reads the list. */
async function runScan(window: BrowserWindow, libraryRoot: string): Promise<unknown> {
  await waitFor(
    window,
    `!!document.querySelector('[aria-label="Rescan folders"]')`,
    15_000,
    'rescan button (is the library root registered?)',
  );
  await window.webContents.executeJavaScript(
    `document.querySelector('[aria-label="Rescan folders"]').click(), true`,
    true,
  );

  // The progress card disappears when the batch completes.
  await waitFor(
    window,
    `document.querySelectorAll('[aria-label^="Play "]').length > 0`,
    90_000,
    'imported tracks',
  );
  // The first row can render before the rest of a fast batch and before the
  // progress card mounts. Give the event stream a turn, then require the batch
  // to be fully quiet before reporting the list.
  await delay(1500);
  await waitFor(
    window,
    `!document.body.innerText.includes('Importing ')`,
    90_000,
    'ingest batch completion',
  );
  await delay(250);

  return evaluate(
    window,
    `(() => {
      const rows = [...document.querySelectorAll('[aria-label^="Play "]')];
      return {
        libraryRoot: ${JSON.stringify(libraryRoot)},
        trackCount: rows.length,
        tracks: rows.map((row) => row.innerText.split('\\n').filter(Boolean)),
      };
    })()`,
  );
}

/** The media route must serve bytes and honour Range, or seeking cannot work. */
async function checkMediaRoute(window: BrowserWindow, libraryRoot: string): Promise<unknown> {
  return evaluate(
    window,
    `(async () => {
      const uri = ${JSON.stringify(libraryRoot)} + 'cadence-test-one.wav';
      const encode = (value) => {
        const bytes = new TextEncoder().encode(value);
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
      };
      const base = globalThis.cadenceDesktop.media;
      const url = base.origin + '/media/' + base.token + '/' + encode(uri);

      const full = await fetch(url);
      const ranged = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
      const forbidden = await fetch(base.origin + '/media/not-the-token/' + encode(uri));
      const escaped = await fetch(
        base.origin + '/media/' + base.token + '/' + encode('file:///C:/Windows/win.ini'),
      );

      return {
        status: full.status,
        contentType: full.headers.get('content-type'),
        acceptRanges: full.headers.get('accept-ranges'),
        rangedStatus: ranged.status,
        rangedContentRange: ranged.headers.get('content-range'),
        rangedBytes: (await ranged.arrayBuffer()).byteLength,
        badTokenStatus: forbidden.status,
        outsideLibraryStatus: escaped.status,
      };
    })()`,
  );
}

/** Same fetch + decode path DesktopWaveformGenerator uses for waveforms. */
async function checkDecode(window: BrowserWindow, libraryRoot: string): Promise<unknown> {
  return evaluate(
    window,
    `(async () => {
      const uri = ${JSON.stringify(libraryRoot)} + 'cadence-test-one.wav';
      const encode = (value) => {
        const bytes = new TextEncoder().encode(value);
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
      };
      const base = globalThis.cadenceDesktop.media;
      const response = await fetch(base.origin + '/media/' + base.token + '/' + encode(uri));
      const context = new OfflineAudioContext(1, 1, 44100);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      return {
        channels: buffer.numberOfChannels,
        durationSeconds: Math.round(buffer.duration * 100) / 100,
        frames: buffer.length,
      };
    })()`,
  );
}

/**
 * Clicks the first track and confirms playback really starts.
 *
 * expo-audio's web player uses a detached `new Audio()` element, so there is no
 * <audio> node in the DOM to inspect. The observable signals are the Media
 * Session (which is also what drives the Windows media overlay) and the mini
 * player's own transport button.
 */
async function checkPlayback(window: BrowserWindow): Promise<unknown> {
  await window.webContents.executeJavaScript(
    `document.querySelector('[aria-label^="Play "]').click(), true`,
    true,
  );

  await waitFor(
    window,
    `navigator.mediaSession?.playbackState === 'playing'`,
    20_000,
    'the media session to report playing',
  );
  // The mini player only offers Pause while audio is actually running.
  await waitFor(
    window,
    `!!document.querySelector('[aria-label="Pause"]')`,
    10_000,
    'the mini player pause control',
  );

  const nowPlaying = await evaluate(
    window,
    `document.querySelector('[aria-label^="Now playing:"]')?.getAttribute('aria-label') ?? null`,
  );

  // Open Now Playing, which renders the elapsed clock and the waveform.
  await window.webContents.executeJavaScript(
    `document.querySelector('[aria-label^="Now playing:"]').click(), true`,
    true,
  );
  await waitFor(
    window,
    `!!document.querySelector('[aria-label="Seek bar"]')`,
    15_000,
    'the Now Playing screen',
  );

  const first = await elapsedSeconds(window);
  await delay(2000);
  const second = await elapsedSeconds(window);
  if (first < 0 || second < 0 || second === first) {
    throw new Error(`Playback position did not advance: ${first} -> ${second}`);
  }

  const mediaSessionState = await evaluate(window, `navigator.mediaSession.playbackState`);
  const mediaSessionTitle = await evaluate(
    window,
    `navigator.mediaSession.metadata?.title ?? null`,
  );
  const mediaSessionArtist = await evaluate(
    window,
    `navigator.mediaSession.metadata?.artist ?? null`,
  );
  const elapsedClock = await evaluate(
    window,
    `document.querySelector('input[aria-label="Seek bar"]')?.getAttribute('aria-valuetext') ?? null`,
  );
  const waveformIsReal = await evaluate(
    window,
    `(() => {
      const bar = document.querySelector('[aria-label="Seek bar"]');
      if (!bar) return false;
      const heights = [...bar.parentElement.querySelectorAll('div')]
        .map((node) => node.getBoundingClientRect().height)
        .filter((height) => height > 0);
      return new Set(heights.map((height) => Math.round(height))).size > 3;
    })()`,
  );
  const outputControls = await checkOutputControls(window);

  return {
    mediaSessionState,
    mediaSessionTitle,
    mediaSessionArtist,
    nowPlaying,
    elapsedClock,
    elapsedSecondsFirst: first,
    elapsedSecondsSecond: second,
    // The test tracks are only a few seconds long, so a wrap back to 0 after
    // the queue advances still counts as progress.
    positionAdvanced: second !== first,
    // A decoded envelope makes the bars differ in height; the fallback is flat.
    waveformIsReal,
    outputControls,
  };
}

/**
 * Exercises the native web range, mute button, persisted output preferences,
 * and the desktop keyboard shortcuts against the same controller instance the
 * UI uses. Reloading is intentional: queue and preferences have separate
 * storage paths, and a smoke pass should prove both can restore together.
 */
async function checkOutputControls(window: BrowserWindow): Promise<unknown> {
  const visibleRange = `(() => [...document.querySelectorAll('input[type="range"][aria-label="Volume"]')]
    .find((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden';
    }) ?? null)()`;
  const visibleButton = (label: string) => `(() => [...document.querySelectorAll(
    '[aria-label=${JSON.stringify(label)}]'
  )].find((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden';
  }) ?? null)()`;

  await waitFor(window, `!!${visibleRange}`, 10_000, 'the volume slider');
  const initial = await evaluate(window, `Number(${visibleRange}.value)`);

  await window.webContents.executeJavaScript(
    `(() => {
      const input = ${visibleRange};
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      ).set;
      setter.call(input, '0.35');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
    true,
  );
  await waitFor(
    window,
    `Math.abs(Number(${visibleRange}.value) - 0.35) < 0.011
      && document.body.innerText.includes('35%')`,
    10_000,
    'the controller volume to reach 35 percent',
  );

  await waitFor(window, `!!${visibleButton('Mute')}`, 10_000, 'the mute button');
  await window.webContents.executeJavaScript(`${visibleButton('Mute')}.click()`, true);
  await waitFor(window, `!!${visibleButton('Unmute')}`, 10_000, 'the player to mute');

  window.webContents.reload();
  await waitFor(window, `document.readyState !== 'loading'`, 30_000, 'reload');
  await waitFor(
    window,
    `!!document.querySelector('[aria-label^="Now playing:"]')
      || !!document.querySelector('[aria-label="Seek bar"]')`,
    45_000,
    'the restored playback session',
  );
  await window.webContents.executeJavaScript(
    `(() => {
      if (document.querySelector('[aria-label="Seek bar"]')) return true;
      document.querySelector('[aria-label^="Now playing:"]')?.click();
      return true;
    })()`,
    true,
  );
  await waitFor(window, `!!document.querySelector('[aria-label="Seek bar"]')`, 15_000, 'Now Playing after reload');
  await waitFor(window, `!!${visibleRange}`, 10_000, 'the restored volume slider');
  await waitFor(window, `!!${visibleButton('Unmute')}`, 10_000, 'the restored muted state');

  const persistedVolume = await evaluate(window, `Number(${visibleRange}.value)`);
  const persistedMuted = await evaluate(window, `!!${visibleButton('Unmute')}`);

  await window.webContents.executeJavaScript(
    `window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', bubbles: true }))`,
    true,
  );
  await waitFor(window, `!!${visibleButton('Mute')}`, 10_000, 'M to unmute');
  await window.webContents.executeJavaScript(
    `window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'ArrowUp', ctrlKey: true, bubbles: true,
    }))`,
    true,
  );
  await waitFor(
    window,
    `Math.abs(Number(${visibleRange}.value) - 0.4) < 0.011`,
    10_000,
    'Control-Up to raise volume',
  );

  return {
    initialVolume: initial,
    setVolume: 0.35,
    mutedBeforeReload: true,
    persistedVolume,
    persistedMuted,
    keyboardUnmuted: Boolean(await evaluate(window, `!!${visibleButton('Mute')}`)),
    keyboardVolume: await evaluate(window, `Number(${visibleRange}.value)`),
  };
}

/** Elapsed position from the accessible slider, whose value is milliseconds. */
async function elapsedSeconds(window: BrowserWindow): Promise<number> {
  const value = await evaluate(
    window,
    `(() => {
      const slider = document.querySelector('input[aria-label="Seek bar"]');
      return slider && !slider.disabled ? Number(slider.value) / 1000 : -1;
    })()`,
  );
  return typeof value === 'number' ? value : -1;
}

/**
 * Web-worker failures never reach `console-message` — the page simply hangs.
 * The SQLite layer runs entirely in a worker, so without this a boot failure
 * shows up as nothing but a timeout.
 */
function attachWorkerDiagnostics(window: BrowserWindow, sink: string[]): void {
  const target = window.webContents.debugger;
  try {
    target.attach('1.3');
  } catch (error) {
    sink.push(`[debugger] could not attach: ${String(error)}`);
    return;
  }

  target.on('message', (_event, method, params: Record<string, unknown>, sessionId) => {
    const scope = sessionId ? 'worker' : 'page';
    if (method === 'Target.attachedToTarget') {
      const session = (params as { sessionId?: string }).sessionId;
      if (session) {
        void target.sendCommand('Runtime.enable', {}, session).catch(() => undefined);
        void target.sendCommand('Log.enable', {}, session).catch(() => undefined);
      }
      return;
    }
    if (method === 'Runtime.exceptionThrown') {
      const details = (params as { exceptionDetails?: { text?: string; exception?: { description?: string } } })
        .exceptionDetails;
      sink.push(
        `[${scope}:exception] ${details?.exception?.description ?? details?.text ?? 'unknown'}`,
      );
      return;
    }
    if (method === 'Log.entryAdded') {
      const entry = (params as { entry?: { level?: string; text?: string; url?: string } }).entry;
      sink.push(`[${scope}:${entry?.level ?? 'log'}] ${entry?.text ?? ''} ${entry?.url ?? ''}`.trim());
      return;
    }
    if (method === 'Runtime.consoleAPICalled') {
      const call = params as { type?: string; args?: { value?: unknown; description?: string }[] };
      const text = (call.args ?? [])
        .map((arg) => String(arg.description ?? arg.value ?? ''))
        .join(' ');
      sink.push(`[${scope}:${call.type ?? 'log'}] ${text}`);
    }
  });

  void target
    .sendCommand('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
    })
    .catch(() => undefined);
  void target.sendCommand('Runtime.enable').catch(() => undefined);
  void target.sendCommand('Log.enable').catch(() => undefined);
}

/**
 * Exercises the app-owned copy path (the same one the Import button and
 * drag-and-drop use) and, critically, that re-importing the same bytes dedupes
 * instead of piling up "song (1).wav" copies.
 */
async function checkManagedImport(
  window: BrowserWindow,
  libraryRoot: string,
): Promise<unknown> {
  const source = `${libraryRoot}cadence-test-one.wav`;
  const uris = grantAudioPaths([toOsPath(source)]);

  await goToLibrary(window);
  const before = await trackCount(window);

  window.webContents.send('shell:openFiles', uris);
  await waitFor(window, `${trackCountExpression} === ${before + 1}`, 60_000, 'the copied track');
  const afterFirst = await trackCount(window);

  // A second import of identical bytes must reuse the existing managed copy.
  window.webContents.send('shell:openFiles', uris);
  await delay(6000);
  const afterSecond = await trackCount(window);

  return {
    before,
    afterFirstImport: afterFirst,
    afterDuplicateImport: afterSecond,
    dedupedOnReimport: afterSecond === afterFirst,
  };
}

/**
 * Deleting a file from a library folder must drop only its row on the next
 * rescan — and must never touch the files that are still there.
 */
async function checkReconcile(window: BrowserWindow, libraryRoot: string): Promise<unknown> {
  const rootPath = toOsPath(libraryRoot);
  const removedName = 'cadence-test-three.wav';
  const filesBefore = readdirSync(rootPath);

  rmSync(`${rootPath}${removedName}`);

  await goToLibrary(window);
  const before = await trackCount(window);
  await window.webContents.executeJavaScript(
    `document.querySelector('[aria-label="Rescan folders"]').click(), true`,
    true,
  );
  await waitFor(
    window,
    `${trackCountExpression} === ${before - 1}
      && !document.body.innerText.toLowerCase().includes('cadence-test-three')`,
    60_000,
    'the removed track to leave the library',
  );

  return {
    filesBefore: filesBefore.length,
    filesAfter: readdirSync(rootPath).length,
    tracksBefore: before,
    tracksAfter: await trackCount(window),
    // The other audio files must survive: reconciliation is row-only.
    survivingFiles: readdirSync(rootPath),
  };
}

/** Captures every primary destination after the core smoke flow has real data. */
async function capturePrimaryScreens(
  window: BrowserWindow,
  options: SmokeOptions,
): Promise<void> {
  const destinations = [
    { label: 'Search', selector: '[aria-label="Search music online"]', name: 'search' },
    { label: 'Downloads', selector: '[aria-label="Find music"]', name: 'downloads' },
    { label: 'Playlists', selector: '[aria-label="New playlist"]', name: 'playlists' },
    { label: 'Settings', selector: '[aria-label="Open account settings"]', name: 'settings' },
  ];

  for (const destination of destinations) {
    await window.webContents.executeJavaScript(
      `(() => {
        const tab = ${navigationItemExpression(destination.label)};
        if (!tab) throw new Error(${JSON.stringify(`${destination.label} is missing.`)});
        tab.click();
        return true;
      })()`,
      true,
    );
    await waitFor(
      window,
      `!!document.querySelector(${JSON.stringify(destination.selector)})`,
      15_000,
      `${destination.label} screen`,
    );
    // Expo Router's tab transition exposes the destination nodes before their
    // opacity animation finishes; capture only the settled surface.
    await delay(600);
    await capture(window, options, destination.name);
  }

  await goToLibrary(window);
  await delay(600);
  await capture(window, options, 'library-with-player');
  await captureAtSize(window, options, 'library-phone', 390, 844);
}

/**
 * Finds a shell destination in either shell. The phone tab bar and the wide
 * sidebar render the same NAV_ITEMS, so matching the label or the visible text
 * works for both — and keeps working against a bundle built before the sidebar
 * carried accessibility labels.
 */
function navigationItemExpression(label: string): string {
  const wanted = JSON.stringify(label);
  return `(document.querySelector('[role="tab"][aria-label=' + JSON.stringify(${wanted}) + ']')
    ?? [...document.querySelectorAll('[role="tab"]')].find(
      (node) => node.innerText.trim() === ${wanted},
    )
    ?? null)`;
}

async function bodyLines(window: BrowserWindow): Promise<Set<string>> {
  const value = await evaluate(
    window,
    `document.body.innerText.split('\\n').map((line) => line.trim()).filter(Boolean)`,
  );
  return new Set(Array.isArray(value) ? (value as string[]) : []);
}

const trackCountExpression = `document.querySelectorAll('[aria-label^="Play "]').length`;

async function trackCount(window: BrowserWindow): Promise<number> {
  const value = await evaluate(window, trackCountExpression);
  return typeof value === 'number' ? value : -1;
}

/** Returns to the library tab, closing Now Playing if it is open. */
async function goToLibrary(window: BrowserWindow): Promise<void> {
  await window.webContents.executeJavaScript(
    `(() => {
      const close = document.querySelector('[aria-label="Close player"]');
      if (close) close.click();
      const tab = ${navigationItemExpression('Home')};
      if (tab) tab.click();
      return true;
    })()`,
    true,
  );
  await waitFor(
    window,
    `!!document.querySelector('[aria-label="Rescan folders"]')`,
    15_000,
    'the library screen',
  );
}

/** Visual evidence for a run that otherwise only reports numbers. */
async function capture(
  window: BrowserWindow,
  options: SmokeOptions,
  name: string,
): Promise<void> {
  if (!options.screenshotDirectory) {
    return;
  }
  try {
    mkdirSync(options.screenshotDirectory, { recursive: true });
    const image = await window.webContents.capturePage();
    writeFileSync(join(options.screenshotDirectory, `${name}.png`), image.toPNG());
  } catch {
    // A missing screenshot must never fail the run it was documenting.
  }
}

/** Temporarily bypasses desktop minimums to exercise the phone breakpoint. */
async function captureAtSize(
  window: BrowserWindow,
  options: SmokeOptions,
  name: string,
  width: number,
  height: number,
): Promise<void> {
  if (!options.screenshotDirectory) return;
  const bounds = window.getBounds();
  const minimumSize = window.getMinimumSize();
  const minimumWidth = minimumSize[0] ?? 720;
  const minimumHeight = minimumSize[1] ?? 560;
  try {
    window.setMinimumSize(320, 480);
    window.setSize(width, height);
    await delay(750);
    await capture(window, options, name);
  } finally {
    window.setMinimumSize(minimumWidth, minimumHeight);
    window.setBounds(bounds);
    await delay(500);
  }
}

async function evaluate(window: BrowserWindow, expression: string): Promise<unknown> {
  return window.webContents.executeJavaScript(expression, true);
}

async function waitFor(
  window: BrowserWindow,
  expression: string,
  timeoutMs: number,
  label: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let satisfied = false;
    try {
      satisfied = Boolean(await window.webContents.executeJavaScript(expression, true));
    } catch {
      // The page may still be navigating; retry until the deadline.
    }
    if (satisfied) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}.`);
    }
    await delay(250);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
