import type { ReactNode } from 'react';
import { View } from 'react-native';

export interface SemanticFormProps {
  accessibilityLabel: string;
  children: ReactNode;
  onSubmit: () => void;
}

/** Native text inputs submit through onSubmitEditing. Web uses a real form. */
export function SemanticForm({ accessibilityLabel, children }: SemanticFormProps) {
  return <View accessibilityLabel={accessibilityLabel}>{children}</View>;
}
