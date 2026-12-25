import { toPlayableUrl } from './desktop/bridge';
import { resolveBrowserUri } from './web/file-store';

export async function resolvePlayableUri(uri: string): Promise<string> {
  return uri.startsWith('cadence-file:') ? resolveBrowserUri(uri) : toPlayableUrl(uri) ?? uri;
}
