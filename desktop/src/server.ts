import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

import { documentHeaderRules } from './headers';
import { artworkDirectory, musicDirectory, rendererDirectory, serverPortFile } from './paths';
import { getLibraryRoots } from './library-roots';
import { decodeFileUri, toOsPath } from './uri';
import { canonicalPath, isWithinDirectory } from './path-policy';

/**
 * Loopback origin for the app.
 *
 * The renderer is the unmodified Expo web export, which references assets at
 * absolute paths and needs OPFS + SharedArrayBuffer, so it must be served from
 * a real origin rather than file://. Serving it from `localhost` additionally
 * means Firebase sees an already-authorized domain and the sign-in popup works
 * exactly as it does in the browser build.
 *
 * Local audio and artwork are streamed back through `/media/<token>/<uri>`
 * because Chromium refuses file:// subresources from an http document.
 */

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.wma': 'audio/x-ms-wma',
};

export interface CadenceServer {
  origin: string;
  token: string;
  close(): Promise<void>;
}

/**
 * Request trace, populated only for `--smoke` runs. Boot problems in the
 * renderer are usually a resource the shell failed to serve, and this is the
 * cheapest place to see that.
 */
export const requestLog: string[] = [];
const tracing = process.argv.includes('--smoke');

function trace(method: string, pathname: string, status: number): void {
  if (tracing) {
    requestLog.push(`${status} ${method} ${pathname}`);
  }
}

export async function startCadenceServer(): Promise<CadenceServer> {
  // Per-launch secret: without it any local process could read arbitrary files
  // through the media route just by guessing the port.
  const token = randomBytes(24).toString('base64url');
  const root = resolve(rendererDirectory());

  const server = createServer((request, response) => {
    if (tracing) {
      const pathname = request.url ?? '';
      response.on('finish', () => trace(request.method ?? 'GET', pathname, response.statusCode));
    }
    handle(request, response, root, token).catch(() => {
      respondEmpty(response, 500);
    });
  });

  await listenOnStablePort(server);

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The Cadence server did not bind to a TCP port.');
  }
  rememberPort(address.port);

  return {
    // `localhost`, not 127.0.0.1: Firebase authorizes the hostname, and the
    // origin string is what its OAuth checks compare against.
    origin: `http://localhost:${address.port}`,
    token,
    close: () => closeServer(server),
  };
}

/**
 * Binds the loopback listener to a port that stays the same across launches.
 *
 * The renderer's SQLite database lives in OPFS, which is keyed by origin — so a
 * changing port silently means a fresh, empty library on every start. The port
 * is therefore chosen once, persisted, and treated as part of the user's data:
 * if it is genuinely taken by another program we stop with a clear message
 * rather than quietly opening a different origin and losing their library.
 */
async function listenOnStablePort(server: Server): Promise<void> {
  const preferred = rememberedPort();

  if (preferred !== null) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await listen(server, preferred);
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
          throw error;
        }
        // A just-closed previous instance can hold the port for a moment.
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 250 * (attempt + 1)));
      }
    }
    throw Object.assign(
      new Error(
        `Cadence uses local port ${preferred} to store your library, and another ` +
          'program is currently using it. Close that program and start Cadence again.',
      ),
      { code: 'CADENCE_PORT_IN_USE', port: preferred },
    );
  }

  // First launch: take a free port from the dynamic range and keep it forever.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = randomInt(49152, 65535);
    try {
      await listen(server, candidate);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
        throw error;
      }
    }
  }
  throw new Error('Could not find a free local port for Cadence to use.');
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolveListening, rejectListening) => {
    const onError = (error: Error) => {
      server.removeListener('listening', onListening);
      rejectListening(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolveListening();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    // Loopback only — never reachable from the network.
    server.listen(port, '127.0.0.1');
  });
}

function rememberedPort(): number | null {
  try {
    const stored: unknown = JSON.parse(readFileSync(serverPortFile(), 'utf8'));
    const port = (stored as { port?: unknown }).port;
    return typeof port === 'number' && port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

function rememberPort(port: number): void {
  if (rememberedPort() === port) {
    return;
  }
  try {
    writeFileSync(serverPortFile(), `${JSON.stringify({ port }, null, 2)}\n`, 'utf8');
  } catch {
    // Losing this file means the next launch picks a new origin and sees an
    // empty library, but it must not stop the app from running right now.
  }
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  token: string,
): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    respondEmpty(response, 405);
    return;
  }

  const url = new URL(request.url ?? '/', 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  if (pathname.startsWith('/media/')) {
    await serveMedia(request, response, pathname, token);
    return;
  }

  await serveStatic(request, response, root, pathname);
}

/** Streams a local audio or artwork file, with the Range support seeking needs. */
async function serveMedia(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  token: string,
): Promise<void> {
  const [, , requestToken, encoded] = pathname.split('/');
  if (!requestToken || !encoded || !tokensMatch(requestToken, token)) {
    respondEmpty(response, 403);
    return;
  }

  let filePath: string;
  try {
    filePath = canonicalPath(toOsPath(decodeFileUri(encoded)));
  } catch {
    respondEmpty(response, 400);
    return;
  }

  if (!isAllowedMediaPath(filePath)) {
    respondEmpty(response, 403);
    return;
  }

  let size: number;
  try {
    const stats = await stat(filePath);
    if (!stats.isFile()) {
      respondEmpty(response, 404);
      return;
    }
    size = stats.size;
  } catch {
    respondEmpty(response, 404);
    return;
  }

  const contentType = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  const baseHeaders: Record<string, string> = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    // Same-origin already satisfies COEP, but being explicit costs nothing and
    // keeps the resource usable if the document's isolation ever changes.
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
  };

  const range = parseRange(request.headers.range, size);
  if (range === 'unsatisfiable') {
    response.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${size}` });
    response.end();
    return;
  }

  if (range) {
    const length = range.end - range.start + 1;
    response.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
      'Content-Length': String(length),
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    pipe(createReadStream(filePath, { start: range.start, end: range.end }), response);
    return;
  }

  response.writeHead(200, { ...baseHeaders, 'Content-Length': String(size) });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  pipe(createReadStream(filePath), response);
}

/**
 * Serves the Expo export with Firebase Hosting's clean-URL behaviour:
 * `/account` resolves to `account.html`, unknown routes fall back to 404.html.
 */
async function serveStatic(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  pathname: string,
): Promise<void> {
  const relative = normalize(pathname).replace(/^([/\\])+/, '');
  const candidate = resolve(root, relative);
  // normalize() collapses `..`; this rejects anything that still escaped.
  if (candidate !== root && !candidate.startsWith(root + sep)) {
    respondEmpty(response, 403);
    return;
  }

  const resolved =
    (await firstExistingFile([
      ...(pathname === '/' ? [] : [candidate, `${candidate}.html`]),
      join(candidate, 'index.html'),
    ])) ?? join(root, '404.html');

  let size: number;
  try {
    size = (await stat(resolved)).size;
  } catch {
    respondEmpty(response, 404);
    return;
  }

  const extension = extname(resolved).toLowerCase();
  const headers: Record<string, string> = {
    'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
    'Content-Length': String(size),
    'X-Content-Type-Options': 'nosniff',
  };

  const rules = documentHeaderRules();
  if (extension === '.html') {
    // Route documents carry the isolation headers; /account relaxes them so the
    // Firebase sign-in popup can open.
    Object.assign(headers, isAccountDocument(resolved, root) ? rules.account : rules.default);
  } else if (isHashedAsset(pathname)) {
    headers['Cache-Control'] = rules.immutableCacheControl;
  }

  const status = resolved.endsWith(`${sep}404.html`) && pathname !== '/404' ? 404 : 200;
  response.writeHead(status, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  pipe(createReadStream(resolved), response);
}

function isAccountDocument(resolved: string, root: string): boolean {
  return resolved.toLowerCase() === join(root, 'account.html').toLowerCase();
}

function isHashedAsset(pathname: string): boolean {
  return pathname.startsWith('/_expo/static/') || pathname.startsWith('/assets/');
}

/**
 * A media request may only reach app-owned storage or a folder the user
 * explicitly added to their library. Paths are resolved first so `..` and
 * symlink-style tricks cannot walk out of those directories.
 */
function isAllowedMediaPath(filePath: string): boolean {
  const target = resolve(filePath);
  const allowedDirectories = [resolve(musicDirectory()), resolve(artworkDirectory())];
  if (allowedDirectories.some((directory) => isInside(directory, target))) {
    return true;
  }
  return getLibraryRoots().some((root) => {
    try {
      return isInside(resolve(toOsPath(root)), target);
    } catch {
      return false;
    }
  });
}

function isInside(directory: string, target: string): boolean {
  return isWithinDirectory(directory, target);
}

function tokensMatch(candidate: string, expected: string): boolean {
  // Hashing first makes the comparison length-independent, so timingSafeEqual
  // cannot throw on a mismatched-length guess.
  const a = createHash('sha256').update(candidate).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

type ParsedRange = { start: number; end: number } | 'unsatisfiable' | null;

function parseRange(header: string | undefined, size: number): ParsedRange {
  if (!header) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) {
    return null;
  }

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return 'unsatisfiable';
  }

  let start: number;
  let end: number;
  if (!rawStart) {
    // Suffix range: the last N bytes.
    const suffixLength = Number(rawEnd);
    if (suffixLength <= 0) {
      return 'unsatisfiable';
    }
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return 'unsatisfiable';
  }
  return { start, end: Math.min(end, size - 1) };
}

async function firstExistingFile(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      if ((await stat(candidate)).isFile()) {
        return candidate;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function pipe(stream: NodeJS.ReadableStream, response: ServerResponse): void {
  stream.on('error', () => response.destroy());
  response.on('close', () => (stream as { destroy?: () => void }).destroy?.());
  stream.pipe(response);
}

function respondEmpty(response: ServerResponse, status: number): void {
  if (!response.headersSent) {
    response.writeHead(status, { 'Content-Length': '0' });
  }
  response.end();
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolveClose) => {
    server.closeAllConnections();
    server.close(() => resolveClose());
  });
}
