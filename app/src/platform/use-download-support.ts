import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { isDesktop } from './desktop/bridge';
import { supportsDownloads } from './download-support';

const subscribe = () => () => {};
const snapshot = () => supportsDownloads(Platform.OS, isDesktop());
const serverSnapshot = () => null;

/** Wait for hydration before routing: Electron and browsers share the web export. */
export function useDownloadSupport(): boolean | null {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
