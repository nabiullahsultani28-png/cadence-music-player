import type { PlayerController } from '@/core/contracts';

/**
 * Portable representation of a source accepted by the P1 harness. `number`
 * is Metro's static-asset handle and `string` is a local or content URI.
 * Deliberately does not expose expo-audio's AudioSource outside this folder.
 */
export type PlaybackSource = number | string;

/**
 * The small projection of a track that playback needs. Production wiring will
 * resolve this from LibraryRepository/Track; the spike resolves bundled and
 * document-picker tracks from an in-memory map.
 */
export interface ResolvedPlaybackTrack {
  id: string;
  source: PlaybackSource;
  title: string;
  artist?: string | null;
  album?: string | null;
  artworkUri?: string | null;
}

export type PlaybackTrackResolver = (
  trackId: string,
) => ResolvedPlaybackTrack | null | Promise<ResolvedPlaybackTrack | null>;

export type PlaybackQueueResolver = (
  trackIds: string[],
) => Map<string, ResolvedPlaybackTrack> | Promise<Map<string, ResolvedPlaybackTrack>>;

/** Extra lifecycle/debug hooks used only by the P1 harness. */
export interface P1PlayerController extends PlayerController {
  /** Releases native playback resources. Never part of the shared core seam. */
  dispose(): void;
  /** Human-readable native/load error for the spike screen. */
  getLastError(): string | null;
}
