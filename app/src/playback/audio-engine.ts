import type { AudioMetadata, AudioSource, AudioStatus } from 'expo-audio';

/** Small injectable boundary: controller tests never load native modules. */
export interface AudioEngine {
  configure(): Promise<void>;
  ready(): Promise<void>;
  player: {
    readonly duration: number;
    playing: boolean;
    volume: number;
    muted: boolean;
    loop: boolean;
    shouldCorrectPitch: boolean;
    play(): void;
    pause(): void;
    replace(source: AudioSource): void;
    seekTo(seconds: number): Promise<void>;
    setPlaybackRate(rate: number, quality?: 'high'): void;
    addListener(event: 'playbackStatusUpdate', listener: (status: AudioStatus) => void): { remove(): void };
    setActiveForLockScreen(active: boolean, metadata: AudioMetadata, options: { showSeekBackward: boolean; showSeekForward: boolean }): void;
    updateLockScreenMetadata(metadata: AudioMetadata): void;
    clearLockScreenControls(): void;
    remove(): void;
  };
  pitchQuality?: 'high';
}
