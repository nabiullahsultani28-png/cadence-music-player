import { useWindowDimensions } from 'react-native';

import { WIDE_BREAKPOINT } from './tokens';

/** True on iPad/Mac-width windows — switches the shell to sidebar layout. */
export function useIsWide(): boolean {
  const { width } = useWindowDimensions();
  return width >= WIDE_BREAKPOINT;
}
