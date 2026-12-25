import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodeFileUri,
  encodeFileUri,
  isDesktop,
  toPlayableUrl,
} from './bridge.ts';

type BridgeHost = typeof globalThis & { cadenceDesktop?: unknown };

function withBridge<T>(run: () => T): T {
  const host = globalThis as BridgeHost;
  host.cadenceDesktop = {
    media: { origin: 'http://localhost:41234', token: 'tok3n' },
  };
  try {
    return run();
  } finally {
    delete host.cadenceDesktop;
  }
}

test('runtimes without the shell are never treated as desktop', () => {
  assert.equal(isDesktop(), false);
  // Native URIs must survive untouched so mobile behaviour cannot change.
  assert.equal(
    toPlayableUrl('file:///data/user/0/com.sultanilabs.cadence/files/Music/a.mp3'),
    'file:///data/user/0/com.sultanilabs.cadence/files/Music/a.mp3',
  );
  assert.equal(toPlayableUrl(null), null);
});

test('file URIs are routed through the loopback media server on desktop', () => {
  withBridge(() => {
    assert.equal(isDesktop(), true);
    const url = toPlayableUrl('file:///C:/Music/Song.mp3');
    assert.ok(url);
    assert.ok(url.startsWith('http://localhost:41234/media/tok3n/'));
    const encoded = url.slice('http://localhost:41234/media/tok3n/'.length);
    assert.equal(decodeFileUri(encoded), 'file:///C:/Music/Song.mp3');
  });
});

test('URLs the renderer can already load are left alone on desktop', () => {
  withBridge(() => {
    assert.equal(toPlayableUrl('https://example.com/a.png'), 'https://example.com/a.png');
    assert.equal(toPlayableUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
    assert.equal(toPlayableUrl('blob:http://localhost/x'), 'blob:http://localhost/x');
    assert.equal(toPlayableUrl(undefined), null);
  });
});

test('encoding round-trips paths with spaces, unicode and URL-unsafe bytes', () => {
  for (const uri of [
    'file:///C:/Users/listener/Music/My%20Song%20(1).mp3',
    'file:///C:/Music/قرارداد/track+a=b?c.flac',
    'file:///home/user/Музыка/песня.ogg',
    'file:///C:/a/b/c.mp3',
  ]) {
    const encoded = encodeFileUri(uri);
    assert.match(encoded, /^[A-Za-z0-9_-]*$/, `not URL-safe: ${encoded}`);
    assert.equal(decodeFileUri(encoded), uri);
  }
});
