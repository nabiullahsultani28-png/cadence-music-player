/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveDesktopPlayerShortcut,
  stepDesktopVolume,
} from './keyboard-shortcuts.ts';

function key(code: string, ctrlKey = false) {
  return { code, ctrlKey, altKey: false, metaKey: false, defaultPrevented: false };
}

test('desktop player shortcuts cover transport, mute, and volume', () => {
  assert.equal(resolveDesktopPlayerShortcut(key('Space'), null), 'toggle');
  assert.equal(resolveDesktopPlayerShortcut(key('ArrowRight', true), null), 'next');
  assert.equal(resolveDesktopPlayerShortcut(key('ArrowLeft', true), null), 'previous');
  assert.equal(resolveDesktopPlayerShortcut(key('ArrowUp', true), null), 'volume-up');
  assert.equal(resolveDesktopPlayerShortcut(key('ArrowDown', true), null), 'volume-down');
  assert.equal(resolveDesktopPlayerShortcut(key('KeyM'), null), 'toggle-mute');
});

test('desktop shortcuts do not hijack interactive controls', () => {
  const button = { closest: () => ({}) } as unknown as EventTarget;
  assert.equal(resolveDesktopPlayerShortcut(key('Space'), button), null);
  assert.equal(resolveDesktopPlayerShortcut(key('ArrowUp', true), button), null);
});

test('desktop shortcuts ignore unrelated or modified keys', () => {
  assert.equal(resolveDesktopPlayerShortcut(key('KeyK'), null), null);
  assert.equal(
    resolveDesktopPlayerShortcut({ ...key('KeyM'), altKey: true }, null),
    null,
  );
});

test('desktop volume steps are rounded and clamped to the native range', () => {
  assert.equal(stepDesktopVolume(0.51, 0.05), 0.55);
  assert.equal(stepDesktopVolume(0.99, 0.05), 1);
  assert.equal(stepDesktopVolume(0.01, -0.05), 0);
});
