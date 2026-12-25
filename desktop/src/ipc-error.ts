/**
 * Electron wraps every rejection from `ipcMain.handle` before the renderer sees
 * it, turning
 *
 *   The audio file is empty or too large.
 *
 * into
 *
 *   Error invoking remote method 'catalog:download': Error: The audio file is…
 *
 * The renderer shows these messages to the user verbatim (the Downloads screen
 * puts them straight into a notice), so without unwrapping, every carefully
 * worded recovery hint arrives with internal plumbing bolted to the front.
 *
 * Pure and dependency-free so it can be tested without booting Electron.
 */
export function unwrapInvokeError(error: unknown, channel: string): string {
  const raw =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const prefix = `Error invoking remote method '${channel}': `;
  const withoutChannel = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
  // Electron serializes the class name too; drop it, but only when it really is
  // one, so a message that happens to contain a colon survives intact.
  const message = withoutChannel.replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/, '').trim();
  return message || 'The desktop app could not complete that action.';
}
