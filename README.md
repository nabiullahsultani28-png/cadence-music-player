# Cadence

A music player that keeps your library on your own device. One codebase runs in the browser, as a desktop app, and as an Android/iOS project.

[Try the web demo](https://nabiullahsultani28-png.github.io/cadence-web/)

![Library on desktop](docs/library.png)

![Now playing](docs/now-playing.png)

<p>
  <img src="docs/phone-library.png" alt="Library at phone size" width="260">
  <img src="docs/phone-now-playing.png" alt="Player at phone size" width="260">
</p>

The songs and covers in these screenshots are generated demo files.

## Features

- Import files, or add music folders on desktop. Titles, artists, albums and covers are read from the files.
- Queue, shuffle, repeat, favorites, playlists, albums, artists and listening history.
- Seek bar, 10-second jumps, volume control, media keys and keyboard shortcuts.
- Picks up where you left off after a restart.
- Discover and stream independent music through the public [Audius](https://audius.co) API. Offline saving is offered only when the artist allows downloads.
- Works without an account. Optional sign-in uses your own Firebase project.

## Built with

TypeScript, React Native, Expo SDK 57, SQLite, Zustand and Electron.

## Run it

Needs Node.js 22.13 or newer.

```
npm run setup     # installs both projects
npm run web       # browser
npm run desktop   # desktop app
```

`npm run build:windows` makes a Windows installer. `npm run android` and `npm run ios` need the usual native tools, and iOS needs a Mac.

## Layout

```
app/       Shared interface, library, playback and Audius code (Expo)
desktop/   Electron shell: file access, tag reading, tray, media keys
scripts/   Commands used from this folder
docs/      Screenshots
```

The desktop app has no interface code of its own. It runs the web build from `app/`, so a fix reaches every platform.

## Tests

```
npm test
npm run typecheck
```

There is also an end-to-end check that drives the real desktop app with generated audio. From `desktop/`:

```
npm run build
node scripts/make-demo-library.mjs demo-library      # prints a file:// address
node node_modules/electron/cli.js . --smoke --smoke-root=<that address> --smoke-profile=<empty folder>
```

It checks scanning, playback, seeking, volume memory, duplicate detection and removed files.

## Optional sign-in

Copy `app/.env.example` to `app/.env.local`, and the two `.example` Firebase files without `.example`, then fill in your own project's values. No keys are included here.

## Status

Tested on Windows and in the browser. The Android and iOS targets are configured but still need testing on real devices. macOS and Linux desktop builds are configured but untested.
