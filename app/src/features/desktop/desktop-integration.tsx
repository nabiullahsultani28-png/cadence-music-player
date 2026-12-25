import { useEffect } from 'react';

import { desktopBridge } from '@/platform';
import { useServices } from '@/services/services-context';
import { useNotices } from '@/ui';

import { useCurrentTrack, useFirePlayerCommand, usePlayerSnapshot } from '../player/hooks';
import {
  resolveDesktopPlayerShortcut,
  stepDesktopVolume,
} from './keyboard-shortcuts';

/**
 * Desktop-only behaviour that must be live regardless of which screen is open:
 * hardware media keys, files opened from outside the app, global keyboard
 * shortcuts, and the now-playing state the tray and window title reflect.
 *
 * Renders nothing, and every effect exits immediately when the desktop bridge
 * is absent, so mounting it on mobile costs a null check.
 */
export function DesktopIntegration() {
  const bridge = desktopBridge();
  const { player, ingestor } = useServices();
  const notices = useNotices();
  const fire = useFirePlayerCommand();
  const snapshot = usePlayerSnapshot();
  const track = useCurrentTrack();

  // Hardware media keys. The Windows media overlay itself comes from
  // expo-audio's mediaSession integration; these are the physical keys, which
  // Chromium only receives when the app has focus.
  useEffect(() => {
    if (!bridge) return;
    return bridge.onMediaKey((key) => {
      switch (key) {
        case 'play':
          fire(player.play());
          return;
        case 'pause':
          fire(player.pause());
          return;
        case 'playpause':
          fire(player.toggle());
          return;
        case 'next':
          fire(player.next());
          return;
        case 'previous':
          fire(player.previous());
          return;
        case 'stop':
          fire(player.pause());
      }
    });
  }, [bridge, fire, player]);

  // Files dropped on the window, opened from Explorer, or passed to a second
  // launch of the app.
  useEffect(() => {
    if (!bridge) return;
    return bridge.onOpenFiles((uris) => {
      if (uris.length === 0) return;
      ingestor.start({ kind: 'pickedFiles', uris }).catch((error: unknown) => {
        notices.error(
          error instanceof Error ? error.message : 'Those files could not be imported.',
        );
      });
    });
  }, [bridge, ingestor, notices]);

  // Desktop keyboard shortcuts. Typing in a text field must never be hijacked.
  useEffect(() => {
    if (!bridge) return;
    const target = globalThis as typeof globalThis & {
      addEventListener?: (type: string, listener: (event: KeyboardEvent) => void) => void;
      removeEventListener?: (type: string, listener: (event: KeyboardEvent) => void) => void;
    };
    if (!target.addEventListener || !target.removeEventListener) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = resolveDesktopPlayerShortcut(event, event.target);
      if (!shortcut) return;
      event.preventDefault();

      switch (shortcut) {
        case 'toggle':
          fire(player.toggle());
          return;
        case 'next':
          fire(player.next());
          return;
        case 'previous':
          fire(player.previous());
          return;
        case 'toggle-mute':
          player.setMuted(!snapshot.muted);
          return;
        case 'volume-up':
          player.setVolume(stepDesktopVolume(snapshot.volume, 0.05));
          return;
        case 'volume-down':
          player.setVolume(stepDesktopVolume(snapshot.volume, -0.05));
      }
    };

    target.addEventListener('keydown', onKeyDown);
    return () => target.removeEventListener?.('keydown', onKeyDown);
  }, [bridge, fire, player, snapshot.muted, snapshot.volume]);

  // Keeps the tray menu and window title in step with playback.
  useEffect(() => {
    if (!bridge) return;
    bridge.setNowPlaying({
      playing: snapshot.state === 'playing',
      title: track?.title ?? null,
      artist: track?.artist ?? null,
    });
  }, [bridge, snapshot.state, track?.title, track?.artist]);

  return null;
}
