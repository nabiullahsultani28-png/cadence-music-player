import type { ComponentProps } from 'react';
import type { Slider } from '@expo/ui/community/slider';

/** The web input needs its own accessible name; adjacent text does not label it. */
export function VolumeSlider(props: ComponentProps<typeof Slider>) {
  return <input type="range" aria-label="Volume" aria-valuetext={`${Math.round((props.value ?? 0) * 100)} percent`}
    min={props.minimumValue ?? 0} max={props.maximumValue ?? 1} step={props.step ?? 0.01}
    value={props.value ?? 0} disabled={props.disabled} onChange={(event) => props.onValueChange?.(Number(event.target.value))}
    style={{ width: '100%', minWidth: 0, height: 32, margin: 0, accentColor: String(props.minimumTrackTintColor ?? '#FF6B52'), cursor: 'pointer' }} />;
}
