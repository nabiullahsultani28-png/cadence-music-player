import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type BrowserWindow } from 'electron';

let currentWindow: () => BrowserWindow | null = () => null;
let currentOrigin: () => string = () => '';
export function configureTrustedIpc(window: () => BrowserWindow | null, origin: () => string): void {
  currentWindow = window; currentOrigin = origin;
}
export function assertTrustedSender(event: IpcMainInvokeEvent | IpcMainEvent): void {
  const window = currentWindow();
  const frame = event.senderFrame;
  if (!window || event.sender !== window.webContents || !frame ||
    frame !== event.sender.mainFrame || new URL(frame.url).origin !== currentOrigin()) {
    throw new Error('This request did not come from the Cadence application.');
  }
}
export function handleTrusted(channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void {
  ipcMain.handle(channel, (event, ...args) => { assertTrustedSender(event); return listener(event, ...args); });
}
