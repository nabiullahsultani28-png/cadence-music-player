import { PlaybackController } from './playback-controller';
import { createExpoAudioEngine } from './expo-audio-engine';
import type { AudioEngine } from './audio-engine';
import type { PlaybackQueueResolver, PlaybackTrackResolver } from './types';

/** Preserve the existing constructor seam; sources now resolve at playback time. */
export class PlayerControllerImpl extends PlaybackController {
  constructor(resolveTrack: PlaybackTrackResolver, _resolveQueue?: PlaybackQueueResolver, engine?: AudioEngine) {
    super(resolveTrack, engine ?? createExpoAudioEngine());
  }
}
