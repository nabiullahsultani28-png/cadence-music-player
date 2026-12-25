import { useEffect, useState } from 'react';

import { AudioPlaylistProbeController } from '@/playback/AudioPlaylistProbeController';

/**
 * Spike-only hook around the AudioPlaylist gapless probe. Runs alongside the
 * main controller so a tester can A/B the S1 seam: same files, two engines.
 */
export function useProbe() {
  const [probe] = useState(() => new AudioPlaylistProbeController());
  const [label, setLabel] = useState(() => probe.getStateLabel());

  useEffect(() => {
    const unsubscribe = probe.onChange(() => setLabel(probe.getStateLabel()));
    return () => {
      unsubscribe();
      probe.dispose();
    };
  }, [probe]);

  return {
    label,
    load: (uris: string[]) => probe.load(uris),
    play: () => probe.play(),
    pause: () => probe.pause(),
    next: () => probe.next(),
    previous: () => probe.previous(),
  };
}
