import { createAudioPlayer, requestNotificationPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { Platform } from 'react-native';
import type { AudioEngine } from './audio-engine';

export function createExpoAudioEngine(): AudioEngine {
  const player = createAudioPlayer(null, { updateInterval: 250, crossOrigin: 'anonymous' });
  return {
    player,
    pitchQuality: Platform.OS === 'ios' ? 'high' : undefined,
    async configure() {
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
      if (Platform.OS === 'android') await requestNotificationPermissionsAsync().catch(() => undefined);
    },
    ready() {
      if (player.isLoaded) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => finish(new Error('This track took too long to load. Please retry.')), 20_000);
        const subscription = player.addListener('playbackStatusUpdate', status => {
          if (status.error) finish(new Error('Could not load this track. Check your connection or retry.'));
          else if (status.isLoaded) finish();
        });
        function finish(error?: Error) {
          clearTimeout(timeout); subscription.remove();
          if (error) reject(error); else resolve();
        }
      });
    },
  };
}
