import type { FormEvent, ReactNode } from 'react';

export interface SemanticFormProps {
  accessibilityLabel: string;
  children: ReactNode;
  onSubmit: () => void;
}

const visuallyHiddenSubmit: React.CSSProperties = {
  border: 0,
  clip: 'rect(0 0 0 0)',
  height: 1,
  margin: -1,
  overflow: 'hidden',
  padding: 0,
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: 1,
};

/**
 * React Native Web renders TextInput as an HTML input, but a View remains a
 * div. Keeping the inputs inside this platform-specific form enables browser
 * autofill/password-manager behavior and implicit submission with Enter.
 */
export function SemanticForm({
  accessibilityLabel,
  children,
  onSubmit,
}: SemanticFormProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form
      aria-label={accessibilityLabel}
      autoComplete="on"
      noValidate
      onSubmit={handleSubmit}
      style={{ display: 'flex', flexDirection: 'column', margin: 0, minWidth: 0 }}>
      {children}
      <button
        aria-hidden="true"
        style={visuallyHiddenSubmit}
        tabIndex={-1}
        type="submit">
        Submit
      </button>
    </form>
  );
}
