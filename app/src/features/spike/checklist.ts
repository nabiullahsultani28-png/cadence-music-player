import { createMMKV } from 'react-native-mmkv';

/**
 * S1–S8 acceptance checklist from PLAN.md P1. Results are recorded on-device
 * during real-device testing and persist across launches via MMKV.
 */
export interface SpikeItem {
  id: string;
  label: string;
  detail: string;
}

export const SPIKE_ITEMS: SpikeItem[] = [
  {
    id: 'S1',
    label: 'Queue + lock-screen metadata',
    detail:
      'Queue of ≥3 local files: transitions play through, correct per-track metadata on lock screen / Control Center / Android notification.',
  },
  {
    id: 'S2',
    label: 'Remote controls',
    detail:
      'Play/pause/next/prev from lock screen, Control Center, Android notification, wired + Bluetooth headset — and next actually advances the queue.',
  },
  {
    id: 'S3',
    label: 'Background survival',
    detail:
      'Screen-locked playback >10 min. Android: with setActiveForLockScreen (and one deliberate run without it to confirm the ~3-min death). Platform-specific force-quit semantics: iOS swipe-away termination is expected; judge Android on foreground-service behavior.',
  },
  {
    id: 'S4',
    label: 'Interruptions',
    detail:
      'Phone call in/out, alarm, other-app audio focus (doNotMix) — correct pause/resume behavior.',
  },
  {
    id: 'S5',
    label: 'Route changes',
    detail: 'Unplug headphones / Bluetooth disconnect → playback pauses, no speaker blast.',
  },
  {
    id: 'S6',
    label: 'Sources, seek, resume',
    detail:
      'Playback from Android content:// and iOS file:// URIs; seek accuracy; resume-last-position after cold start.',
  },
  {
    id: 'S7',
    label: 'Envelope decode (non-gating)',
    detail:
      'react-native-audio-api decodeAudioData on the same files off the play path — no session conflict while a track plays.',
  },
  {
    id: 'S8',
    label: 'Playback rate (non-gating)',
    detail: '0.5×–2× with pitch correction sounding sane.',
  },
];

export type SpikeResult = 'untested' | 'pass' | 'fail';

const storage = createMMKV({ id: 'spike-checklist' });

const key = (id: string) => `result:${id}`;

export function getResult(id: string): SpikeResult {
  return (storage.getString(key(id)) as SpikeResult | undefined) ?? 'untested';
}

export function setResult(id: string, result: SpikeResult): void {
  storage.set(key(id), result);
}

export function getNotes(): string {
  return storage.getString('notes') ?? '';
}

export function setNotes(notes: string): void {
  storage.set('notes', notes);
}
