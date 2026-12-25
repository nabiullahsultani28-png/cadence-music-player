const CHUNK_BYTES = 4 * 1024 * 1024;
const INTERRUPTED = 'The audio connection was interrupted. Please retry the download.';

interface TransferOptions {
  signal: AbortSignal;
  maxBytes: number;
  write: (chunk: Uint8Array) => Promise<void>;
  progress: (bytes: number, total: number | null) => void;
  request?: typeof fetch;
}

/** Bounded ranges avoid long provider connections; validators prevent mixed files. */
export async function transferAudio(url: string, options: TransferOptions): Promise<void> {
  const request = options.request ?? fetch;
  let bytes = 0;
  let total: number | null = null;
  let validator: string | null = null;
  let failures = 0;
  let transferUrl = url;
  while (true) {
    options.signal.throwIfAborted();
    if (bytes > 0 && !validator) throw new Error(INTERRUPTED);
    const headers: Record<string, string> = { Range: `bytes=${bytes}-${bytes + CHUNK_BYTES - 1}` };
    if (bytes > 0 && validator) headers['If-Range'] = validator;
    let response: Response;
    try { response = await request(transferUrl, { signal: options.signal, headers }); }
    catch {
      options.signal.throwIfAborted();
      if (++failures <= 2) continue;
      throw new Error(INTERRUPTED);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('The provider did not return an audio file. Please retry.');
    try {
      if ((response.status !== 200 && response.status !== 206) ||
        /text\/|json/i.test(response.headers.get('content-type') ?? '')) {
        throw new Error('The provider could not deliver the audio file. Please retry.');
      }
      const tag = response.headers.get('etag');
      const currentValidator = tag && !tag.startsWith('W/') ? tag : response.headers.get('last-modified');
      if (bytes > 0 && (response.status !== 206 || currentValidator !== validator)) {
        throw new Error('The audio file changed or could not resume safely. Please retry.');
      }
      const length = Number(response.headers.get('content-length')) || null;
      let expectedEnd: number | null;
      let responseTotal: number | null;
      if (response.status === 206) {
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
        const start = Number(range?.[1]), end = Number(range?.[2]), size = Number(range?.[3]);
        if (!range || start !== bytes || end < start || end >= size || end >= bytes + CHUNK_BYTES ||
          !Number.isSafeInteger(size) || (length !== null && length !== end - start + 1)) {
          throw new Error('The provider returned an invalid audio range. Please retry.');
        }
        expectedEnd = end + 1; responseTotal = size;
      } else { expectedEnd = length; responseTotal = length; }
      if (total !== null && responseTotal !== total) throw new Error('The audio file changed. Please retry.');
      total = responseTotal;
      if (total !== null && total > options.maxBytes) throw new Error('This file exceeds the 150 MB offline limit.');
      validator = currentValidator;
      // The discovery API may pick a different replica on each redirect. Keep
      // this transfer on its resolved file so If-Range refers to the same copy.
      if (bytes === 0 && response.url) transferUrl = response.url;
      let interrupted = false;
      while (true) {
        options.signal.throwIfAborted();
        let next: ReadableStreamReadResult<Uint8Array>;
        try { next = await reader.read(); }
        catch { options.signal.throwIfAborted(); interrupted = true; break; }
        if (next.done) break;
        if (bytes + next.value.length > options.maxBytes) throw new Error('This file exceeds the 150 MB offline limit.');
        if (expectedEnd !== null && bytes + next.value.length > expectedEnd) {
          throw new Error('The provider returned an invalid audio length. Please retry.');
        }
        await options.write(next.value);
        bytes += next.value.length;
        options.progress(bytes, total);
      }
      if (interrupted || (expectedEnd !== null && bytes !== expectedEnd)) {
        if (++failures > 2) throw new Error(INTERRUPTED);
        continue;
      }
      if (!bytes) throw new Error('The provider returned an empty audio file. Please retry.');
      if (total === null || bytes === total) return;
      failures = 0;
    } finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  }
}
