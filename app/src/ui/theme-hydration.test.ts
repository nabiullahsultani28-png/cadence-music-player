import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveHydratedColorScheme } from './theme-hydration.ts';

test('server and first browser render use the same deterministic theme', () => {
  assert.equal(resolveHydratedColorScheme(null, false), 'dark');
  assert.equal(resolveHydratedColorScheme('light', false), 'dark');
  assert.equal(resolveHydratedColorScheme('dark', false), 'dark');
});

test('browser preference is applied only after hydration', () => {
  assert.equal(resolveHydratedColorScheme('light', true), 'light');
  assert.equal(resolveHydratedColorScheme('dark', true), 'dark');
  assert.equal(resolveHydratedColorScheme(null, true), 'dark');
});
