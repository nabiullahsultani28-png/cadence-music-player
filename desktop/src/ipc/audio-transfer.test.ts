import test from 'node:test';
import assert from 'node:assert/strict';
import { transferAudio } from './audio-transfer.ts';

const headers = { 'content-type': 'audio/wav', 'last-modified': 'Sun, 06 Sep 2026 22:18:11 GMT' };
const run = async (request: typeof fetch, write = async (_chunk: Uint8Array) => {}) =>
  transferAudio('https://example.test/audio', { request, signal: new AbortController().signal,
    maxBytes: 150 * 1024 * 1024, write, progress: () => {} });

test('resumes after a disconnected response without duplicating written bytes', async () => {
  const written: number[] = []; let calls = 0;
  const request: typeof fetch = async (url, init) => {
    calls++;
    const requested = new Headers(init?.headers);
    if (calls === 1) {
      let reads = 0;
      const response = new Response(new ReadableStream({ pull(controller) {
        if (reads++ === 0) controller.enqueue(new Uint8Array([1, 2]));
        else controller.error(new Error('terminated'));
      } }), { status: 206, headers: { ...headers, 'content-range': 'bytes 0-3/4' } });
      Object.defineProperty(response, 'url', { value: 'https://replica.example.test/file' });
      return response;
    }
    assert.equal(requested.get('range'), 'bytes=2-4194305');
    assert.equal(requested.get('if-range'), headers['last-modified']);
    assert.equal(url, 'https://replica.example.test/file');
    return new Response(new Uint8Array([3, 4]), { status: 206, headers: { ...headers, 'content-range': 'bytes 2-3/4' } });
  };
  await run(request, async chunk => { written.push(...chunk); });
  assert.equal(calls, 2); assert.deepEqual(written, [1, 2, 3, 4]);
});

test('downloads sequential ranges and permits a server returning the whole file', async () => {
  const written: number[] = []; let calls = 0;
  await run(async () => new Response(new Uint8Array([7, 8]), { headers: { ...headers, 'content-length': '2' } }),
    async chunk => { written.push(...chunk); });
  await run(async () => {
    const start = calls++;
    return new Response(new Uint8Array([start]), { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${start}/2` } });
  }, async chunk => { written.push(...chunk); });
  assert.deepEqual(written, [7, 8, 0, 1]);
});

test('rejects mismatched resume offsets and changed file validators', async () => {
  for (const changed of [false, true]) {
    let calls = 0; const written: number[] = [];
    await assert.rejects(run(async () => {
      const first = calls++ === 0;
      return new Response(new Uint8Array([1]), { status: 206, headers: { ...headers,
        'last-modified': !first && changed ? 'Mon, 07 Sep 2026 22:18:11 GMT' : headers['last-modified'],
        'content-range': first || !changed ? 'bytes 0-0/2' : 'bytes 1-1/2' } });
    }, async chunk => { written.push(...chunk); }), /invalid audio range|changed/);
    assert.deepEqual(written, [1]);
  }
});

test('rejects oversized and non-audio responses before writing', async () => {
  let writes = 0;
  await assert.rejects(run(async () => new Response('oops', { headers: { 'content-type': 'application/json' } }), async () => { writes++; }), /could not deliver/);
  await assert.rejects(run(async () => new Response(new Uint8Array([1]), { headers: { ...headers, 'content-length': String(151 * 1024 * 1024) } }), async () => { writes++; }), /150 MB/);
  assert.equal(writes, 0);
});

test('does not retry disk failures or a cancelled transfer', async () => {
  let calls = 0;
  const request: typeof fetch = async () => { calls++; return new Response(new Uint8Array([1]), { headers }); };
  await assert.rejects(run(request, async () => { throw new Error('disk full'); }), /disk full/);
  assert.equal(calls, 1);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(transferAudio('https://example.test/audio', { request, signal: controller.signal,
    maxBytes: 100, write: async () => {}, progress: () => {} }), /abort/i);
  assert.equal(calls, 1);
  const active = new AbortController();
  await assert.rejects(transferAudio('https://example.test/audio', { request, signal: active.signal,
    maxBytes: 100, write: async () => { active.abort(); }, progress: () => {} }), /abort/i);
  assert.equal(calls, 2);
});

test('exhausted network retries return a useful error', async () => {
  let calls = 0;
  await assert.rejects(run(async () => { calls++; throw new Error('fetch failed'); }), /connection was interrupted.*retry/);
  assert.equal(calls, 3);
});
