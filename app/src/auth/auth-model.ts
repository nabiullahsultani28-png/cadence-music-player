export type AuthFormMode = 'signIn' | 'signUp';

export interface AuthFormInput {
  displayName?: string;
  email: string;
  password: string;
  confirmPassword?: string;
}

export interface AuthFormErrors {
  displayName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateAuthForm(
  mode: AuthFormMode,
  input: AuthFormInput,
): AuthFormErrors {
  const errors: AuthFormErrors = {};
  const email = normalizeEmail(input.email);

  if (mode === 'signUp' && (input.displayName?.trim().length ?? 0) > 80) {
    errors.displayName = 'Keep your name under 80 characters.';
  }

  if (!email) {
    errors.email = 'Enter your email address.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!input.password) {
    errors.password = 'Enter your password.';
  } else if (mode === 'signUp' && input.password.length < 8) {
    errors.password = 'Use at least 8 characters.';
  }

  if (mode === 'signUp') {
    if (!input.confirmPassword) {
      errors.confirmPassword = 'Confirm your password.';
    } else if (input.confirmPassword !== input.password) {
      errors.confirmPassword = 'The passwords do not match.';
    }
  }

  return errors;
}

export function hasAuthFormErrors(errors: AuthFormErrors): boolean {
  return Object.values(errors).some(Boolean);
}

export type ReauthenticationMethod = 'google' | 'password' | 'unsupported';

export function getReauthenticationMethod(
  providerIds: readonly string[],
): ReauthenticationMethod {
  if (providerIds.includes('google.com')) return 'google';
  if (providerIds.includes('password')) return 'password';
  return 'unsupported';
}

export function getAuthErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('code' in error)) return null;
  const code = String((error as { code?: unknown }).code ?? '');
  return code || null;
}

/**
 * Password recovery must not disclose whether an email belongs to an account.
 * Firebase projects with email-enumeration protection normally avoid these
 * responses, but masking them here keeps the client safe in every environment.
 */
export function shouldMaskPasswordResetError(error: unknown): boolean {
  switch (getAuthErrorCode(error)) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/user-disabled':
    case 'auth/user-not-found':
      return true;
    default:
      return false;
  }
}

/**
 * Firebase errors are intentionally converted to recovery-focused copy. Login
 * errors do not reveal whether an email is registered.
 */
export function getAuthErrorMessage(error: unknown): string {
  switch (getAuthErrorCode(error)) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/user-disabled':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'That email or password is not correct.';
    case 'auth/email-already-in-use':
      return "We couldn't create that account. Try signing in or use another email.";
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a little, then try again.';
    case 'auth/network-request-failed':
      return 'You appear to be offline. Your local music is still available.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method has not been enabled yet.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in yet.';
    case 'auth/account-exists-with-different-credential':
    case 'auth/credential-already-in-use':
      return 'This email already uses another sign-in method.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Allow pop-ups and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled.';
    case 'auth/user-mismatch':
      return 'Choose the Google account already connected to Cadence.';
    case 'auth/missing-password':
      return 'Enter your current password.';
    case 'auth/web-storage-unsupported':
      return 'Your browser is blocking the storage needed to keep you signed in. Allow site data and try again.';
    case 'auth/requires-recent-login':
      return 'We could not confirm a recent sign-in. Confirm your identity again and retry.';
    case 'auth/id-token-expired':
    case 'auth/invalid-user-token':
    case 'auth/user-token-expired':
      return 'Your session expired. Sign out, then sign in again.';
    case 'auth/requires-sign-in':
      return 'Sign in before continuing.';
    case 'auth/action-in-progress':
      return 'Another account action is already in progress.';
    case 'auth/configuration-not-found':
    case 'auth/configuration-mismatch':
    case 'auth/argument-error':
    case 'auth/invalid-api-key':
      return 'Account services are not configured yet. Your local music is still available.';
    default:
      return 'Account services are temporarily unavailable. Your local music is still available.';
  }
}
