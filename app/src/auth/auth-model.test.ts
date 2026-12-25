import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getAuthErrorMessage,
  getReauthenticationMethod,
  hasAuthFormErrors,
  normalizeEmail,
  shouldMaskPasswordResetError,
  validateAuthForm,
} from './auth-model.ts';

test('normalizes email addresses before authentication', () => {
  assert.equal(normalizeEmail('  Person@Example.COM '), 'person@example.com');
});

test('sign-up validation requires a valid email and strong matching password', () => {
  const errors = validateAuthForm('signUp', {
    displayName: 'Listener',
    email: 'not-an-email',
    password: 'short',
    confirmPassword: 'different',
  });

  assert.equal(errors.email, 'Enter a valid email address.');
  assert.equal(errors.password, 'Use at least 8 characters.');
  assert.equal(errors.confirmPassword, 'The passwords do not match.');
  assert.equal(hasAuthFormErrors(errors), true);
});

test('sign-in accepts legacy Firebase passwords longer than the provider minimum', () => {
  assert.deepEqual(
    validateAuthForm('signIn', {
      email: 'listener@example.com',
      password: '123456',
    }),
    {},
  );
});

test('sign-up validation treats required values containing only whitespace as empty', () => {
  const errors = validateAuthForm('signUp', {
    displayName: '   ',
    email: '   ',
    password: '',
    confirmPassword: '',
  });

  assert.equal(errors.displayName, undefined);
  assert.equal(errors.email, 'Enter your email address.');
  assert.equal(errors.password, 'Enter your password.');
  assert.equal(errors.confirmPassword, 'Confirm your password.');
});

test('credential errors do not reveal whether an account exists', () => {
  const wrongPassword = getAuthErrorMessage({ code: 'auth/wrong-password' });
  const missingUser = getAuthErrorMessage({ code: 'auth/user-not-found' });
  const disabledUser = getAuthErrorMessage({ code: 'auth/user-disabled' });
  assert.equal(wrongPassword, missingUser);
  assert.equal(wrongPassword, disabledUser);
  assert.equal(wrongPassword, 'That email or password is not correct.');
});

test('sign-up conflict copy does not confirm that an account exists', () => {
  const message = getAuthErrorMessage({ code: 'auth/email-already-in-use' });

  assert.equal(
    message,
    "We couldn't create that account. Try signing in or use another email.",
  );
  assert.doesNotMatch(message, /already (exists|registered|uses)/i);
});

test('password recovery masks responses that reveal account status', () => {
  assert.equal(
    shouldMaskPasswordResetError({ code: 'auth/user-not-found' }),
    true,
  );
  assert.equal(
    shouldMaskPasswordResetError({ code: 'auth/user-disabled' }),
    true,
  );
  assert.equal(
    shouldMaskPasswordResetError({ code: 'auth/network-request-failed' }),
    false,
  );
});

test('network errors preserve confidence in the local library', () => {
  assert.match(
    getAuthErrorMessage({ code: 'auth/network-request-failed' }),
    /local music is still available/i,
  );
});

test('configuration errors never expose raw provider diagnostics', () => {
  assert.equal(
    getAuthErrorMessage({
      code: 'auth/argument-error',
      message: 'Firebase: Error (auth/argument-error).',
    }),
    'Account services are not configured yet. Your local music is still available.',
  );
});

test('unknown errors never expose raw provider diagnostics', () => {
  const rawDiagnostic = 'Firebase internal details that should stay private';

  assert.equal(
    getAuthErrorMessage(
      Object.assign(new Error(rawDiagnostic), { code: 'auth/internal-error' }),
    ),
    'Account services are temporarily unavailable. Your local music is still available.',
  );
  assert.doesNotMatch(
    getAuthErrorMessage(new Error(rawDiagnostic)),
    new RegExp(rawDiagnostic),
  );
});

test('blocked Google popups get actionable recovery copy', () => {
  assert.match(
    getAuthErrorMessage({ code: 'auth/popup-blocked' }),
    /allow pop-ups/i,
  );
});

test('blocked browser persistence explains how to restore the session capability', () => {
  assert.match(
    getAuthErrorMessage({ code: 'auth/web-storage-unsupported' }),
    /allow site data/i,
  );
});

test('concurrent account actions and unauthorized domains have specific recovery copy', () => {
  assert.match(
    getAuthErrorMessage({ code: 'auth/action-in-progress' }),
    /already in progress/i,
  );
  assert.match(
    getAuthErrorMessage({ code: 'auth/unauthorized-domain' }),
    /not authorized/i,
  );
});

test('chooses the linked provider needed for secure account deletion', () => {
  assert.equal(getReauthenticationMethod(['password']), 'password');
  assert.equal(getReauthenticationMethod(['google.com']), 'google');
  assert.equal(
    getReauthenticationMethod(['password', 'google.com', 'password']),
    'google',
  );
  assert.equal(getReauthenticationMethod(['github.com']), 'unsupported');
});

test('reauthentication errors use actionable safe copy', () => {
  assert.equal(
    getAuthErrorMessage({ code: 'auth/user-mismatch' }),
    'Choose the Google account already connected to Cadence.',
  );
  assert.equal(
    getAuthErrorMessage({ code: 'auth/user-token-expired' }),
    'Your session expired. Sign out, then sign in again.',
  );
  assert.equal(
    getAuthErrorMessage({ code: 'auth/missing-password' }),
    'Enter your current password.',
  );
});
