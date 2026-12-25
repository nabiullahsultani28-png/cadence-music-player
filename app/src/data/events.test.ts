import assert from 'node:assert/strict';
import test from 'node:test';

import { LibraryChangeEmitter } from './events.ts';

test('a failing library observer cannot block its peers', () => {
  const emitter = new LibraryChangeEmitter();
  const seen: string[] = [];
  emitter.subscribe(() => {
    throw new Error('observer failed');
  });
  emitter.subscribe((change) => seen.push(change.scope));

  assert.doesNotThrow(() => emitter.emit({ scope: 'all' }));
  assert.deepEqual(seen, ['all']);
});

test('unsubscribed library observers stop receiving changes', () => {
  const emitter = new LibraryChangeEmitter();
  let calls = 0;
  const unsubscribe = emitter.subscribe(() => {
    calls += 1;
  });
  emitter.emit({ scope: 'all' });
  unsubscribe();
  emitter.emit({ scope: 'all' });
  assert.equal(calls, 1);
});
