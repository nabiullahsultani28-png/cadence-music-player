import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  hasAuthFormErrors,
  getReauthenticationMethod,
  normalizeEmail,
  useAuth,
  validateAuthForm,
  type AuthFormErrors,
  type AuthFormMode,
  type ReauthenticationMethod,
} from '@/auth';
import { APP_NAME } from '@/core/branding';
import { useNotices, useTheme } from '@/ui';
import { SemanticForm } from '@/ui/components/semantic-form';

export default function AccountScreen() {
  const auth = useAuth();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const leaveAccount = () => {
    if (Platform.OS === 'web') {
      const location = (
        globalThis as typeof globalThis & {
          location?: { assign?: (url: string) => void };
        }
      ).location;
      if (location?.assign) {
        // The music routes require cross-origin isolation for SQLite WASM,
        // while /account relaxes those headers for the Google popup. A full
        // document navigation is required for the browser to apply new headers.
        location.assign('/');
        return;
      }
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  if (auth.status === 'initializing') {
    return (
      <View
        accessibilityLiveRegion="polite"
        style={[styles.centered, { backgroundColor: theme.colors.bg }]}> 
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={[theme.type.bodyStrong, { color: theme.colors.text }]}>Checking account…</Text>
        <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>Your local library is ready either way.</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.root, { backgroundColor: theme.colors.bg }]}> 
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          alignItems: 'center',
          paddingTop: insets.top + theme.space.lg,
          paddingBottom: insets.bottom + theme.space.x3l,
          paddingHorizontal: theme.space.lg,
        }}>
        <View style={styles.shell}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to music"
            onPress={leaveAccount}
            hitSlop={8}
            style={({ pressed }) => [
              styles.backButton,
              { opacity: pressed ? 0.55 : 1 },
            ]}>
            <Ionicons name="arrow-back" size={20} color={theme.colors.textSecondary} />
            <Text style={[theme.type.subStrong, { color: theme.colors.textSecondary }]}>Music</Text>
          </Pressable>

          {auth.user ? (
            <SignedInAccount onDone={leaveAccount} />
          ) : (
            <SignedOutAccount />
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SignedOutAccount() {
  const auth = useAuth();
  const theme = useTheme();
  const notices = useNotices();
  const [mode, setMode] = useState<AuthFormMode>('signIn');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formErrors, setFormErrors] = useState<AuthFormErrors>({});
  const displayNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);

  const pending = auth.pendingAction !== null;
  const disabled = pending || !auth.configured || auth.status === 'unavailable';
  const isSignUp = mode === 'signUp';

  const clearActionError = () => {
    auth.clearError();
  };

  const switchMode = (nextMode: AuthFormMode) => {
    setMode(nextMode);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setFormErrors({});
    auth.clearError();
  };

  const submit = async () => {
    const nextErrors = validateAuthForm(mode, {
      displayName,
      email,
      password,
      confirmPassword,
    });
    setFormErrors(nextErrors);
    auth.clearError();
    if (hasAuthFormErrors(nextErrors)) {
      if (nextErrors.displayName) displayNameRef.current?.focus();
      else if (nextErrors.email) emailRef.current?.focus();
      else if (nextErrors.password) passwordRef.current?.focus();
      else if (nextErrors.confirmPassword) confirmPasswordRef.current?.focus();
      return;
    }

    try {
      if (isSignUp) {
        const result = await auth.signUp(displayName, email, password);
        if (!result.verificationSent) {
          notices.info('Account created. Use Resend to request a verification email.');
        } else if (!result.profileUpdated) {
          notices.info('Account created. Your profile name can be added later.');
        } else {
          notices.success('Account created. Check your inbox to verify your email.');
        }
      } else {
        await auth.signIn(email, password);
        notices.success('Welcome back.');
      }
      setPassword('');
      setConfirmPassword('');
    } catch {
      // AuthProvider owns action error copy so the form has one source of truth.
    }
  };

  const resetPassword = async () => {
    auth.clearError();
    const normalized = normalizeEmail(email);
    const emailError = validateAuthForm('signIn', {
      email: normalized,
      password: 'placeholder',
    }).email;
    if (emailError) {
      setFormErrors({ email: emailError });
      emailRef.current?.focus();
      return;
    }
    setFormErrors({});
    try {
      await auth.resetPassword(normalized);
      notices.success('If that account exists, a password reset email is on its way.');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
    } catch {
      // AuthProvider owns action error copy.
    }
  };

  const googleSignIn = async () => {
    auth.clearError();
    try {
      await auth.signInWithGoogle();
    } catch {
      // AuthProvider owns action error copy.
    }
  };

  return (
    <View>
      <View style={styles.hero}>
        <View
          style={[
            styles.logoMark,
            { backgroundColor: theme.colors.accent, borderRadius: theme.radius.lg },
          ]}>
          <Ionicons
            accessibilityElementsHidden
            importantForAccessibility="no"
            name="musical-notes"
            size={30}
            color={theme.colors.onAccent}
          />
        </View>
        <Text accessibilityRole="header" style={[theme.type.display, { color: theme.colors.text, textAlign: 'center' }]}> 
          {isSignUp ? `Join ${APP_NAME}` : 'Welcome back'}
        </Text>
        <Text style={[theme.type.body, { color: theme.colors.textSecondary, textAlign: 'center' }]}> 
          Sign in across devices now. Playlist, favorite, and settings sync is coming next. Audio always stays on this device.
        </Text>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.lg,
            padding: theme.space.xl,
          },
        ]}>
        {!auth.configured || auth.status === 'unavailable' ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.infoBanner,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
                marginBottom: theme.space.lg,
              },
            ]}>
            <Ionicons
              accessibilityElementsHidden
              importantForAccessibility="no"
              name="cloud-offline-outline"
              size={20}
              color={theme.colors.accent}
            />
            <Text style={[theme.type.caption, styles.bannerText, { color: theme.colors.textSecondary }]}> 
              {!auth.configured
                ? 'Account services need Firebase configuration. The local music player remains fully available.'
                : 'Account services could not connect. Your local music is safe; try connecting again.'}
            </Text>
            {auth.configured ? (
              <Pressable
                accessibilityRole="button"
                onPress={auth.retryInitialization}
                style={styles.retryAction}>
                <Text style={[theme.type.caption, { color: theme.colors.accent }]}>Try again</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {Platform.OS === 'web' ? (
          <>
            <SecondaryButton
              disabled={disabled}
              icon="logo-google"
              loading={auth.pendingAction === 'google'}
              label={auth.pendingAction === 'google' ? 'Finishing sign-in…' : 'Continue with Google'}
              onPress={() => void googleSignIn()}
            />
            <View style={[styles.divider, { marginVertical: theme.space.lg }]}> 
              <View style={[styles.dividerLine, { backgroundColor: theme.colors.border }]} />
              <Text style={[theme.type.micro, { color: theme.colors.textTertiary }]}>OR</Text>
              <View style={[styles.dividerLine, { backgroundColor: theme.colors.border }]} />
            </View>
          </>
        ) : null}

        <SemanticForm
          accessibilityLabel={isSignUp ? `Create a ${APP_NAME} account` : `Sign in to ${APP_NAME}`}
          onSubmit={() => void submit()}>
        {isSignUp ? (
          <AuthField
            inputRef={displayNameRef}
            label="Name"
            value={displayName}
            onChangeText={(value) => {
              setDisplayName(value);
              setFormErrors((current) => ({ ...current, displayName: undefined }));
              clearActionError();
            }}
            autoCapitalize="words"
            autoComplete="name"
            error={formErrors.displayName}
            editable={!pending}
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
          />
        ) : null}

        <AuthField
          inputRef={emailRef}
          label="Email"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setFormErrors((current) => ({ ...current, email: undefined }));
            clearActionError();
          }}
          aria-required
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          spellCheck={false}
          textContentType="emailAddress"
          error={formErrors.email}
          editable={!pending}
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />

        <View>
          <AuthField
            inputRef={passwordRef}
            label="Password"
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setFormErrors((current) => ({ ...current, password: undefined }));
              clearActionError();
            }}
            aria-required
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            spellCheck={false}
            textContentType={isSignUp ? 'newPassword' : 'password'}
            error={formErrors.password}
            editable={!pending}
            returnKeyType={isSignUp ? 'next' : 'go'}
            onSubmitEditing={
              isSignUp
                ? () => confirmPasswordRef.current?.focus()
                : Platform.OS === 'web'
                  ? undefined
                  : () => void submit()
            }
            trailing={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                accessibilityState={{ disabled: pending }}
                disabled={pending}
                onPress={() => setShowPassword((shown) => !shown)}
                style={styles.passwordToggle}>
                <Ionicons
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={theme.colors.textTertiary}
                />
              </Pressable>
            }
          />
          {!isSignUp ? (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => void resetPassword()}
              accessibilityState={{
                disabled,
                busy: auth.pendingAction === 'resetPassword',
              }}
              style={({ pressed }) => ({ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', marginTop: -4, marginBottom: theme.space.xs, opacity: pressed ? 0.6 : 1 })}>
              <Text style={[theme.type.caption, { color: theme.colors.accent }]}>
                {auth.pendingAction === 'resetPassword' ? 'Sending reset link…' : 'Forgot password?'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {isSignUp ? (
          <AuthField
            inputRef={confirmPasswordRef}
            label="Confirm password"
            value={confirmPassword}
            onChangeText={(value) => {
              setConfirmPassword(value);
              setFormErrors((current) => ({ ...current, confirmPassword: undefined }));
              clearActionError();
            }}
            aria-required
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            spellCheck={false}
            textContentType="newPassword"
            error={formErrors.confirmPassword}
            editable={!pending}
            returnKeyType="go"
            onSubmitEditing={Platform.OS === 'web' ? undefined : () => void submit()}
          />
        ) : null}

        {auth.error && auth.status !== 'unavailable' ? (
          <Text
            accessibilityLiveRegion="assertive"
            accessibilityRole="alert"
            selectable
            style={[
              theme.type.caption,
              {
                color: theme.colors.danger,
                marginBottom: theme.space.md,
                textAlign: 'center',
              },
            ]}>
            {auth.error}
          </Text>
        ) : null}

        <PrimaryButton
          disabled={disabled}
          loading={auth.pendingAction === 'signIn' || auth.pendingAction === 'signUp'}
          label={isSignUp ? 'Create account' : 'Sign in'}
          onPress={() => void submit()}
        />
        </SemanticForm>

        <View style={[styles.modeRow, { marginTop: theme.space.lg }]}> 
          <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}> 
            {isSignUp ? 'Already have an account?' : 'New to Cadence?'}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={pending}
            onPress={() => switchMode(isSignUp ? 'signIn' : 'signUp')}
            hitSlop={8}>
            <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}> 
              {isSignUp ? 'Sign in' : 'Create account'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function SignedInAccount({ onDone }: { onDone: () => void }) {
  const auth = useAuth();
  const theme = useTheme();
  const notices = useNotices();
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletionPassword, setDeletionPassword] = useState('');
  const [deletionPasswordError, setDeletionPasswordError] = useState<string>();
  const [showDeletionPassword, setShowDeletionPassword] = useState(false);
  const deletionPasswordRef = useRef<TextInput>(null);
  const user = auth.user;

  const initials = useMemo(() => {
    const source = user?.displayName || user?.email || 'C';
    return source
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('');
  }, [user?.displayName, user?.email]);

  const reauthenticationMethod = useMemo(
    () =>
      getReauthenticationMethod(
        user?.providerData.map((item) => item.providerId) ?? [],
      ),
    [user?.providerData],
  );

  useEffect(() => {
    if (confirmingDelete && reauthenticationMethod === 'password') {
      deletionPasswordRef.current?.focus();
    }
  }, [confirmingDelete, reauthenticationMethod]);

  if (!user) return null;
  const provider = user.providerData.some((item) => item.providerId === 'google.com')
    ? 'Google'
    : 'Email and password';

  const performSignOut = async () => {
    auth.clearError();
    try {
      await auth.signOut();
      notices.success('Signed out. Your local music remains on this device.');
    } catch {
      // AuthProvider owns the visible error.
    }
  };

  const performDelete = async () => {
    auth.clearError();
    setDeletionPasswordError(undefined);
    if (reauthenticationMethod === 'password' && !deletionPassword) {
      setDeletionPasswordError('Enter your current password.');
      deletionPasswordRef.current?.focus();
      return;
    }
    try {
      await auth.deleteAccount(deletionPassword);
      notices.success('Account deleted. Your local music was not removed.');
    } catch {
      // AuthProvider owns the visible error.
      if (reauthenticationMethod === 'password') {
        deletionPasswordRef.current?.focus();
      }
    } finally {
      setDeletionPassword('');
      setShowDeletionPassword(false);
    }
  };

  return (
    <View>
      <View style={styles.hero}>
        <View
          accessibilityLabel={`${user.displayName || user.email || 'Cadence'} profile`}
          style={[
            styles.avatar,
            { backgroundColor: theme.colors.accent, borderRadius: theme.radius.pill },
          ]}>
          <Text style={[theme.type.heading, { color: theme.colors.onAccent }]}>{initials}</Text>
        </View>
        <Text accessibilityRole="header" style={[theme.type.display, { color: theme.colors.text, textAlign: 'center' }]}> 
          {user.displayName || 'Your account'}
        </Text>
        <Text style={[theme.type.body, { color: theme.colors.textSecondary, textAlign: 'center' }]}> 
          {user.email}
        </Text>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.lg,
            padding: theme.space.xl,
          },
        ]}>
        <AccountDetail label="Session" value="Signed in on this device" />
        <AccountDetail label="Sign-in method" value={provider} />
        <AccountDetail label="Email" value={user.emailVerified ? 'Verified' : 'Verification needed'} />
        <AccountDetail label="Cloud sync" value="Coming next — audio stays local" />

        {!user.emailVerified && provider === 'Email and password' ? (
          <View
            style={[
              styles.infoBanner,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
                marginTop: theme.space.lg,
              },
            ]}>
            <Ionicons
              accessibilityElementsHidden
              importantForAccessibility="no"
              name="mail-unread-outline"
              size={20}
              color={theme.colors.accent}
            />
            <Text style={[theme.type.caption, styles.bannerText, { color: theme.colors.textSecondary }]}>Verify your email before cloud sync is enabled.</Text>
            <View style={styles.verificationActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: auth.pendingAction !== null,
                  busy: auth.pendingAction === 'verifyEmail',
                }}
                disabled={auth.pendingAction !== null}
                onPress={() => {
                  auth.clearError();
                  void auth
                    .resendVerification()
                    .then(() => notices.success('Verification email sent.'))
                    .catch(() => {
                      // AuthProvider owns the visible error.
                    });
                }}
                style={styles.verificationAction}>
                <Text style={[theme.type.caption, { color: theme.colors.accent }]}> 
                  {auth.pendingAction === 'verifyEmail' ? 'Sending…' : 'Resend'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: auth.pendingAction !== null,
                  busy: auth.pendingAction === 'refreshAccount',
                }}
                disabled={auth.pendingAction !== null}
                onPress={() => {
                  auth.clearError();
                  void auth
                    .refreshAccount()
                    .then(() => {
                      if (user.emailVerified) notices.success('Email verified.');
                      else notices.info('Verification is still pending.');
                    })
                    .catch(() => {
                      // AuthProvider owns the visible error.
                    });
                }}
                style={styles.verificationAction}>
                <Text style={[theme.type.caption, { color: theme.colors.accent }]}> 
                  {auth.pendingAction === 'refreshAccount' ? 'Checking…' : 'Refresh'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {auth.error ? (
          <Text
            accessibilityLiveRegion="assertive"
            accessibilityRole="alert"
            style={[theme.type.caption, { color: theme.colors.danger, marginTop: theme.space.lg, textAlign: 'center' }]}> 
            {auth.error}
          </Text>
        ) : null}

        <View style={{ marginTop: theme.space.xl, gap: theme.space.md }}>
          <PrimaryButton label="Back to music" onPress={onDone} />

          {confirmingSignOut ? (
            <ConfirmationRow
              confirmLabel={auth.pendingAction === 'signOut' ? 'Signing out…' : 'Confirm sign out'}
              disabled={auth.pendingAction !== null}
              loading={auth.pendingAction === 'signOut'}
              message="Your local music and playlists stay on this device."
              onCancel={() => setConfirmingSignOut(false)}
              onConfirm={() => void performSignOut()}
            />
          ) : (
            <SecondaryButton
              disabled={auth.pendingAction !== null}
              icon="log-out-outline"
              label="Sign out"
              onPress={() => {
                auth.clearError();
                setConfirmingDelete(false);
                setConfirmingSignOut(true);
              }}
            />
          )}

          {confirmingDelete ? (
            <DeleteAccountConfirmation
              method={reauthenticationMethod}
              password={deletionPassword}
              passwordError={deletionPasswordError}
              passwordRef={deletionPasswordRef}
              showPassword={showDeletionPassword}
              confirmLabel={auth.pendingAction === 'deleteAccount' ? 'Verifying and deleting…' : reauthenticationMethod === 'google' ? 'Continue with Google and delete' : reauthenticationMethod === 'password' ? 'Verify and delete' : 'Delete account'}
              disabled={auth.pendingAction !== null}
              loading={auth.pendingAction === 'deleteAccount'}
              onCancel={() => {
                setConfirmingDelete(false);
                setDeletionPassword('');
                setDeletionPasswordError(undefined);
                setShowDeletionPassword(false);
                auth.clearError();
              }}
              onPasswordChange={(value) => {
                setDeletionPassword(value);
                setDeletionPasswordError(undefined);
                auth.clearError();
              }}
              onTogglePassword={() => setShowDeletionPassword((shown) => !shown)}
              onConfirm={() => void performDelete()}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={auth.pendingAction !== null}
              onPress={() => {
                auth.clearError();
                setConfirmingSignOut(false);
                setDeletionPassword('');
                setDeletionPasswordError(undefined);
                setShowDeletionPassword(false);
                setConfirmingDelete(true);
              }}
              style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Text style={[theme.type.caption, { color: theme.colors.danger }]}>Delete account…</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

function AuthField({
  inputRef,
  label,
  error,
  trailing,
  ...props
}: React.ComponentProps<typeof TextInput> & {
  inputRef?: RefObject<TextInput | null>;
  label: string;
  error?: string;
  trailing?: React.ReactNode;
}) {
  const theme = useTheme();
  const fieldId = useId();
  const labelId = `${fieldId}-label`;
  const errorId = `${fieldId}-error`;
  return (
    <View style={{ marginBottom: theme.space.md }}>
      <Text nativeID={labelId} style={[theme.type.caption, { color: theme.colors.textSecondary, marginBottom: theme.space.xs, marginLeft: theme.space.xs }]}> 
        {label}
      </Text>
      <View
        style={[
          styles.inputShell,
          {
            backgroundColor: theme.colors.bg,
            borderColor: error ? theme.colors.danger : theme.colors.border,
            borderRadius: theme.radius.md,
          },
        ]}>
        <TextInput
          ref={inputRef}
          nativeID={fieldId}
          accessibilityLabel={label}
          accessibilityLabelledBy={labelId}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={!!error}
          placeholderTextColor={theme.colors.textTertiary}
          selectionColor={theme.colors.accent}
          style={[theme.type.body, styles.input, { color: theme.colors.text }]}
          {...props}
        />
        {trailing}
      </View>
      {error ? (
        <Text nativeID={errorId} accessibilityLiveRegion="assertive" accessibilityRole="alert" style={[theme.type.caption, { color: theme.colors.danger, marginLeft: theme.space.xs, marginTop: theme.space.xs }]}> 
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function PrimaryButton({ label, loading = false, disabled = false, onPress }: { label: string; loading?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        {
          backgroundColor: pressed ? theme.colors.accentPressed : theme.colors.accent,
          borderRadius: theme.radius.pill,
          opacity: disabled ? 0.45 : 1,
        },
      ]}>
      {loading ? <ActivityIndicator color={theme.colors.onAccent} /> : null}
      <Text style={[theme.type.subStrong, { color: theme.colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({ label, icon, loading = false, disabled = false, onPress }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; loading?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : theme.colors.surfaceRaised,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.pill,
          borderWidth: StyleSheet.hairlineWidth,
          opacity: disabled ? 0.45 : 1,
        },
      ]}>
      {loading ? (
        <ActivityIndicator color={theme.colors.text} />
      ) : (
        <Ionicons
          accessibilityElementsHidden
          importantForAccessibility="no"
          name={icon}
          size={19}
          color={theme.colors.text}
        />
      )}
      <Text style={[theme.type.subStrong, { color: theme.colors.text }]}>{label}</Text>
    </Pressable>
  );
}

function AccountDetail({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.detailRow, { borderBottomColor: theme.colors.border, paddingVertical: theme.space.md }]}> 
      <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>{label}</Text>
      <Text style={[theme.type.subStrong, styles.detailValue, { color: theme.colors.text }]}>{value}</Text>
    </View>
  );
}

function DeleteAccountConfirmation({
  method,
  password,
  passwordError,
  passwordRef,
  showPassword,
  confirmLabel,
  disabled,
  loading,
  onCancel,
  onPasswordChange,
  onTogglePassword,
  onConfirm,
}: {
  method: ReauthenticationMethod;
  password: string;
  passwordError?: string;
  passwordRef: RefObject<TextInput | null>;
  showPassword: boolean;
  confirmLabel: string;
  disabled: boolean;
  loading: boolean;
  onCancel: () => void;
  onPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onConfirm: () => void;
}) {
  const theme = useTheme();
  const message =
    method === 'google'
      ? 'Confirm with the Google account connected to Cadence. Your audio on this device will not be deleted.'
      : method === 'password'
        ? 'Enter your current password to delete the login account. Your audio on this device will not be deleted.'
        : 'This deletes the login account. It does not delete audio stored on this device.';

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.confirmation,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
          padding: theme.space.lg,
        },
      ]}>
      <Text style={[theme.type.caption, { color: theme.colors.textSecondary, textAlign: 'center' }]}>
        {message}
      </Text>
      {method === 'password' ? (
        <AuthField
          inputRef={passwordRef}
          label="Current password"
          value={password}
          onChangeText={onPasswordChange}
          onSubmitEditing={onConfirm}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          spellCheck={false}
          editable={!disabled}
          returnKeyType="go"
          error={passwordError}
          trailing={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              disabled={disabled}
              onPress={onTogglePassword}
              style={styles.passwordToggle}>
              <Ionicons
                accessibilityElementsHidden
                importantForAccessibility="no"
                name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={theme.colors.textTertiary}
              />
            </Pressable>
          }
        />
      ) : null}
      <View style={styles.confirmationActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onCancel}
          style={({ pressed }) => ({
            minHeight: 44,
            justifyContent: 'center',
            paddingHorizontal: theme.space.md,
            opacity: disabled || pressed ? 0.55 : 1,
          })}>
          <Text style={[theme.type.subStrong, { color: theme.colors.textSecondary }]}>Cancel</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled, busy: loading }}
          disabled={disabled}
          onPress={onConfirm}
          style={({ pressed }) => ({
            minHeight: 44,
            justifyContent: 'center',
            paddingHorizontal: theme.space.md,
            opacity: disabled || pressed ? 0.55 : 1,
          })}>
          <Text style={[theme.type.subStrong, { color: theme.colors.danger }]}>{confirmLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ConfirmationRow({ message, confirmLabel, danger = false, disabled, loading = false, onCancel, onConfirm }: { message: string; confirmLabel: string; danger?: boolean; disabled: boolean; loading?: boolean; onCancel: () => void; onConfirm: () => void }) {
  const theme = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={[styles.confirmation, { backgroundColor: theme.colors.surfaceRaised, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.space.lg }]}> 
      <Text style={[theme.type.caption, { color: theme.colors.textSecondary, textAlign: 'center' }]}>{message}</Text>
      <View style={styles.confirmationActions}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onCancel} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.space.md, opacity: disabled || pressed ? 0.55 : 1 })}>
          <Text style={[theme.type.subStrong, { color: theme.colors.textSecondary }]}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: loading }} disabled={disabled} onPress={onConfirm} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.space.md, opacity: disabled || pressed ? 0.55 : 1 })}>
          <Text style={[theme.type.subStrong, { color: danger ? theme.colors.danger : theme.colors.accent }]}>{confirmLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  shell: { width: '100%', maxWidth: 460 },
  backButton: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8 },
  hero: { alignItems: 'center', gap: 12, marginVertical: 20 },
  logoMark: { width: 62, height: 62, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  avatar: { width: 78, height: 78, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  card: { borderWidth: StyleSheet.hairlineWidth },
  infoBanner: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  bannerText: { flex: 1 },
  retryAction: { minWidth: 72, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  verificationActions: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  verificationAction: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  inputShell: { minHeight: 50, flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, paddingRight: 14 },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10 },
  passwordToggle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  actionButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20 },
  modeRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6 },
  detailRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  detailValue: { flex: 1, textAlign: 'right' },
  confirmation: { gap: 10, borderWidth: StyleSheet.hairlineWidth },
  confirmationActions: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
});
