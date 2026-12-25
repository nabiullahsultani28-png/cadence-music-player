import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type ActionCodeSettings,
  type User,
} from 'firebase/auth';
import { Platform } from 'react-native';

import {
  getAuthErrorMessage,
  getReauthenticationMethod,
  normalizeEmail,
  shouldMaskPasswordResetError,
} from './auth-model';
import { getFirebaseAuth } from './firebase-client';
import { isFirebaseConfigured } from './firebase-config';

export type AuthStatus =
  | 'initializing'
  | 'unavailable'
  | 'signedOut'
  | 'signedIn';
export type AuthAction =
  | 'signIn'
  | 'signUp'
  | 'google'
  | 'resetPassword'
  | 'verifyEmail'
  | 'refreshAccount'
  | 'signOut'
  | 'deleteAccount';

export interface AccountCreationResult {
  profileUpdated: boolean;
  verificationSent: boolean;
}

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  userRevision: number;
  configured: boolean;
  pendingAction: AuthAction | null;
  error: string | null;
  clearError: () => void;
  retryInitialization: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    displayName: string,
    email: string,
    password: string,
  ) => Promise<AccountCreationResult>;
  signInWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getWebEmailActionSettings(): ActionCodeSettings | undefined {
  if (Platform.OS !== 'web') return undefined;

  const origin = (
    globalThis as typeof globalThis & { location?: { origin?: string } }
  ).location?.origin;
  if (!origin) return undefined;

  try {
    const accountUrl = new URL('/account', origin);
    if (accountUrl.protocol !== 'http:' && accountUrl.protocol !== 'https:') {
      return undefined;
    }
    return { url: accountUrl.toString(), handleCodeInApp: false };
  } catch {
    return undefined;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(
    isFirebaseConfigured ? 'initializing' : 'unavailable',
  );
  const [user, setUser] = useState<User | null>(null);
  const [userRevision, setUserRevision] = useState(0);
  const [initializationAttempt, setInitializationAttempt] = useState(0);
  const [pendingAction, setPendingAction] = useState<AuthAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actionInFlight = useRef(false);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void getFirebaseAuth()
      .then((auth) => {
        if (!active) return;
        unsubscribe = onAuthStateChanged(
          auth,
          (nextUser) => {
            if (!active) return;
            setError(null);
            setUser(nextUser);
            setStatus(nextUser ? 'signedIn' : 'signedOut');
          },
          (authError) => {
            if (!active) return;
            setUser(null);
            setError(getAuthErrorMessage(authError));
            setStatus('unavailable');
          },
        );

      })
      .catch((initializationError: unknown) => {
        if (!active) return;
        setUser(null);
        setError(getAuthErrorMessage(initializationError));
        setStatus('unavailable');
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [initializationAttempt]);

  const retryInitialization = useCallback(() => {
    if (!isFirebaseConfigured || actionInFlight.current) return;
    setError(null);
    setUser(null);
    setStatus('initializing');
    setInitializationAttempt((attempt) => attempt + 1);
  }, []);

  const runAction = useCallback(
    async <Result,>(
      action: AuthAction,
      operation: () => Promise<Result>,
    ): Promise<Result> => {
      if (actionInFlight.current) {
        const inProgressError = Object.assign(
          new Error('Another account action is already running.'),
          {
          code: 'auth/action-in-progress',
          },
        );
        setError(getAuthErrorMessage(inProgressError));
        throw inProgressError;
      }
      actionInFlight.current = true;
      setPendingAction(action);
      setError(null);
      try {
        return await operation();
      } catch (actionError) {
        setError(getAuthErrorMessage(actionError));
        throw actionError;
      } finally {
        actionInFlight.current = false;
        setPendingAction(null);
      }
    },
    [],
  );

  const signIn = useCallback(
    (email: string, password: string) =>
      runAction('signIn', async () => {
        const auth = await getFirebaseAuth();
        await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
      }),
    [runAction],
  );

  const signUp = useCallback(
    (displayName: string, email: string, password: string) =>
      runAction('signUp', async () => {
        const auth = await getFirebaseAuth();
        const credential = await createUserWithEmailAndPassword(
          auth,
          normalizeEmail(email),
          password,
        );
        const name = displayName.trim();
        let profileUpdated = true;
        let verificationSent = true;

        if (name) {
          try {
            await updateProfile(credential.user, { displayName: name });
          } catch {
            profileUpdated = false;
          }
        }

        try {
          await sendEmailVerification(
            credential.user,
            getWebEmailActionSettings(),
          );
        } catch {
          verificationSent = false;
        }

        return { profileUpdated, verificationSent };
      }),
    [runAction],
  );

  const signInWithGoogle = useCallback(
    () =>
      runAction('google', async () => {
        if (Platform.OS !== 'web') {
          throw Object.assign(
            new Error('Google sign-in is currently available on the Cadence website.'),
            { code: 'auth/operation-not-allowed' },
          );
        }
        const auth = await getFirebaseAuth();
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
      }),
    [runAction],
  );

  const resetPassword = useCallback(
    (email: string) =>
      runAction('resetPassword', async () => {
        const auth = await getFirebaseAuth();
        try {
          await sendPasswordResetEmail(
            auth,
            normalizeEmail(email),
            getWebEmailActionSettings(),
          );
        } catch (resetError) {
          if (!shouldMaskPasswordResetError(resetError)) throw resetError;
        }
      }),
    [runAction],
  );

  const resendVerification = useCallback(
    () =>
      runAction('verifyEmail', async () => {
        if (!user) {
          throw Object.assign(new Error('Authentication is required.'), {
            code: 'auth/requires-sign-in',
          });
        }
        await sendEmailVerification(user, getWebEmailActionSettings());
      }),
    [runAction, user],
  );

  const refreshAccount = useCallback(
    () =>
      runAction('refreshAccount', async () => {
        if (!user) {
          throw Object.assign(new Error('Authentication is required.'), {
            code: 'auth/requires-sign-in',
          });
        }
        await reload(user);
        setUserRevision((revision) => revision + 1);
      }),
    [runAction, user],
  );

  const signOut = useCallback(
    () =>
      runAction('signOut', async () => {
        const auth = await getFirebaseAuth();
        await firebaseSignOut(auth);
      }),
    [runAction],
  );

  const deleteAccount = useCallback(
    (password?: string) =>
      runAction('deleteAccount', async () => {
        if (!user) {
          throw Object.assign(new Error('Authentication is required.'), {
            code: 'auth/requires-sign-in',
          });
        }

        const method = getReauthenticationMethod(
          user.providerData.map((provider) => provider.providerId),
        );
        if (method === 'google') {
          if (Platform.OS !== 'web') {
            throw Object.assign(
              new Error('Google reauthentication is available on the Cadence website.'),
              { code: 'auth/operation-not-allowed' },
            );
          }
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          await reauthenticateWithPopup(user, provider);
        } else if (method === 'password') {
          if (!user.email) {
            throw Object.assign(new Error('Authentication is required.'), {
              code: 'auth/requires-sign-in',
            });
          }
          if (!password) {
            throw Object.assign(new Error('A password is required.'), {
              code: 'auth/missing-password',
            });
          }
          const credential = EmailAuthProvider.credential(user.email, password);
          await reauthenticateWithCredential(user, credential);
        }

        await deleteUser(user);
      }),
    [runAction, user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      userRevision,
      configured: isFirebaseConfigured,
      pendingAction,
      error,
      clearError: () => setError(null),
      retryInitialization,
      signIn,
      signUp,
      signInWithGoogle,
      resetPassword,
      resendVerification,
      refreshAccount,
      signOut,
      deleteAccount,
    }),
    [
      status,
      user,
      userRevision,
      pendingAction,
      error,
      retryInitialization,
      signIn,
      signUp,
      signInWithGoogle,
      resetPassword,
      resendVerification,
      refreshAccount,
      signOut,
      deleteAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
