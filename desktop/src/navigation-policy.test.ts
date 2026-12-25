import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyNavigationUrl } from './navigation-policy.ts';

const APP_ORIGIN = 'http://127.0.0.1:62020';
const AUTH_HOSTS = new Set(['accounts.google.com', 'example-project.firebaseapp.com']);

test('keeps only the exact app origin inside the main window', () => {
  assert.equal(
    classifyNavigationUrl('http://127.0.0.1:62020/library?sort=added', APP_ORIGIN, AUTH_HOSTS),
    'internal',
  );
  assert.equal(
    classifyNavigationUrl('http://127.0.0.1:62021/library', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
});

test('allows configured Firebase and Google HTTPS hosts as auth popups', () => {
  assert.equal(
    classifyNavigationUrl('https://accounts.google.com/o/oauth2/auth', APP_ORIGIN, AUTH_HOSTS),
    'auth-popup',
  );
  assert.equal(
    classifyNavigationUrl(
      'https://example-project.firebaseapp.com/__/auth/handler',
      APP_ORIGIN,
      AUTH_HOSTS,
    ),
    'auth-popup',
  );
});

test('does not trust lookalike, subdomain, or insecure auth hosts', () => {
  assert.equal(
    classifyNavigationUrl('https://accounts.google.com.evil.example/login', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
  assert.equal(
    classifyNavigationUrl('https://sub.accounts.google.com/login', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
  assert.equal(
    classifyNavigationUrl('http://accounts.google.com/login', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
});

test('hands only explicitly safe external schemes to the system', () => {
  assert.equal(
    classifyNavigationUrl('https://cadence.example/help', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
  assert.equal(
    classifyNavigationUrl('http://localhost:3000/help', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
  assert.equal(
    classifyNavigationUrl('mailto:support@example.com?subject=Cadence', APP_ORIGIN, AUTH_HOSTS),
    'external',
  );
});

test('blocks dangerous, custom, local-file, and malformed URLs', () => {
  for (const url of [
    'javascript:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'file:///C:/Windows/System32/calc.exe',
    'shell:AppsFolder/example',
    'cadence-custom://open',
    'not a URL',
  ]) {
    assert.equal(classifyNavigationUrl(url, APP_ORIGIN, AUTH_HOSTS), 'blocked', url);
  }
});
