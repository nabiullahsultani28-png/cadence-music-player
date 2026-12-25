import assert from 'node:assert/strict';
import test from 'node:test';

import { unwrapInvokeError } from './ipc-error.ts';

test('strips the Electron invoke wrapper so the user sees the real message', () => {
  const wrapped = new Error(
    "Error invoking remote method 'catalog:download': Error: The audio file is empty or too large.",
  );
  assert.equal(
    unwrapInvokeError(wrapped, 'catalog:download'),
    'The audio file is empty or too large.',
  );
});

test('keeps colons that belong to the message', () => {
  const wrapped = new Error(
    "Error invoking remote method 'metadata:read': Error: Could not read tags: the file ended early.",
  );
  assert.equal(
    unwrapInvokeError(wrapped, 'metadata:read'),
    'Could not read tags: the file ended early.',
  );
});

test('leaves an already-clean message alone', () => {
  assert.equal(
    unwrapInvokeError(new Error('Download cancelled.'), 'catalog:download'),
    'Download cancelled.',
  );
});

test('only unwraps the channel that was actually called', () => {
  const wrapped = new Error("Error invoking remote method 'files:delete': Error: Denied.");
  assert.equal(
    unwrapInvokeError(wrapped, 'catalog:download'),
    "Error invoking remote method 'files:delete': Error: Denied.",
  );
});

test('falls back to something sayable when there is no message', () => {
  assert.equal(
    unwrapInvokeError(new Error(''), 'downloads:cancel'),
    'The desktop app could not complete that action.',
  );
  assert.equal(
    unwrapInvokeError(undefined, 'downloads:cancel'),
    'The desktop app could not complete that action.',
  );
});
