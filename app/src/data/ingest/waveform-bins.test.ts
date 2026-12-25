import assert from 'node:assert/strict';
import test from 'node:test';

import {
  WAVEFORM_BIN_COUNT,
  envelopeFromDecodedAudio,
  exceedsDecodeBudget,
} from './waveform-bins.ts';

function bufferOf(channels: number[][], sampleRate = 1000) {
  const length = channels[0]?.length ?? 0;
  return {
    length,
    numberOfChannels: channels.length,
    duration: length / sampleRate,
    getChannelData: (channel: number) => channels[channel] ?? [],
  };
}

test('a silent buffer produces a flat envelope rather than NaN', () => {
  const envelope = envelopeFromDecodedAudio('t', bufferOf([new Array(2048).fill(0)]));
  assert.ok(envelope);
  assert.ok(envelope.rms);
  assert.equal(envelope.peaks.length, WAVEFORM_BIN_COUNT);
  assert.equal(envelope.rms.length, WAVEFORM_BIN_COUNT);
  assert.ok(envelope.peaks.every((value) => value === 0));
  assert.ok(envelope.rms.every((value) => value === 0));
});

test('peaks are normalized against the loudest bin', () => {
  // Quiet everywhere except one loud region, which must reach exactly 1.
  const samples = new Array(WAVEFORM_BIN_COUNT * 4).fill(0.1);
  samples[10] = 0.4;
  const envelope = envelopeFromDecodedAudio('t', bufferOf([samples]));
  assert.ok(envelope);
  assert.ok(envelope.rms);
  assert.equal(Math.max(...envelope.peaks), 1);
  // 0.1 / 0.4 = 0.25 for every other bin.
  assert.ok(envelope.peaks.filter((value) => Math.abs(value - 0.25) < 1e-9).length > 700);
  assert.ok(envelope.peaks.every((value) => value >= 0 && value <= 1));
  assert.ok(envelope.rms.every((value) => value >= 0 && value <= 1));
});

test('channels are downmixed to mono before binning', () => {
  const length = WAVEFORM_BIN_COUNT;
  // Perfectly out-of-phase stereo cancels to silence when downmixed.
  const envelope = envelopeFromDecodedAudio(
    't',
    bufferOf([new Array(length).fill(0.5), new Array(length).fill(-0.5)]),
  );
  assert.ok(envelope);
  assert.ok(envelope.peaks.every((value) => value === 0));
});

test('duration comes from the decoded buffer', () => {
  const decoded = envelopeFromDecodedAudio('t', bufferOf([new Array(2000).fill(0.2)], 1000));
  assert.equal(decoded?.durationMs, 2000);
});

test('an unusable decoded duration falls back to the metadata hint', () => {
  const envelope = envelopeFromDecodedAudio(
    't',
    { length: 4, numberOfChannels: 1, duration: Number.NaN, getChannelData: () => [0, 0, 0, 0] },
    7500,
  );
  assert.equal(envelope?.durationMs, 7500);
});

test('empty buffers yield no envelope', () => {
  assert.equal(envelopeFromDecodedAudio('t', bufferOf([[]])), null);
  assert.equal(
    envelopeFromDecodedAudio('t', {
      length: 10,
      numberOfChannels: 0,
      duration: 1,
      getChannelData: () => [],
    }),
    null,
  );
});

test('the decode budget only rejects known-long durations', () => {
  assert.equal(exceedsDecodeBudget(undefined), false);
  assert.equal(exceedsDecodeBudget(0), false);
  assert.equal(exceedsDecodeBudget(14 * 60 * 1000), false);
  assert.equal(exceedsDecodeBudget(16 * 60 * 1000), true);
});
