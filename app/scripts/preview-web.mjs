import { createServer } from 'node:http';
import { existsSync, readFile, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portArg = process.argv.find((arg) => arg.startsWith('--port='));
const rootArg = process.argv.find((arg) => arg.startsWith('--root='));
const publicRoot = path.resolve(
  repoRoot,
  rootArg?.slice('--root='.length) ?? 'dist',
);
const port = Number(portArg?.slice('--port='.length) ?? process.env.PORT ?? 8081);

const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.svg', 'image/svg+xml'],
  ['.ttf', 'font/ttf'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.hbc', 'application/octet-stream'],
  ['.wasm', 'application/wasm'],
  ['.map', 'application/json; charset=utf-8'],
]);

function commonHeaders(filePath, requestPath = '') {
  const immutable =
    filePath.includes(`${path.sep}_expo${path.sep}static${path.sep}`) ||
    filePath.includes(`${path.sep}assets${path.sep}`);
  const isAccountPage =
    requestPath === '/account' || requestPath.startsWith('/account/');
  const isolationHeaders = isAccountPage
    ? {
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Cross-Origin-Embedder-Policy': 'unsafe-none',
      }
    : {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      };

  return {
    ...isolationHeaders,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': immutable
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=0, must-revalidate',
  };
}

function sendText(response, status, body, requestPath = '') {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    ...commonHeaders('', requestPath),
  });
  response.end(body);
}

const server = createServer((request, response) => {
  const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host}`);
  const cleanPath = decodeURIComponent(requestUrl.pathname);
  let filePath = path.resolve(publicRoot, cleanPath === '/' ? 'index.html' : `.${cleanPath}`);

  if (!filePath.startsWith(publicRoot)) {
    sendText(response, 403, 'Forbidden', cleanPath);
    return;
  }

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = path.join(publicRoot, 'index.html');
  }

  readFile(filePath, (error, data) => {
    if (error) {
      sendText(response, 500, error.message, cleanPath);
      return;
    }

    response.writeHead(200, {
      'Content-Type': contentTypes.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream',
      ...commonHeaders(filePath, cleanPath),
    });
    response.end(data);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Cadence preview: http://127.0.0.1:${port}`);
});
