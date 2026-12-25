export type DesktopPlayerShortcut =
  | 'toggle'
  | 'next'
  | 'previous'
  | 'toggle-mute'
  | 'volume-up'
  | 'volume-down';

interface KeyboardEventLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  defaultPrevented: boolean;
}

interface ClosestTarget {
  isContentEditable?: boolean;
  parentElement?: ClosestTarget | null;
  closest?: (selectors: string) => unknown;
  tagName?: string;
}

const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="radio"]',
  '[role="slider"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="textbox"]',
].join(',');

export function resolveDesktopPlayerShortcut(
  event: KeyboardEventLike,
  target: EventTarget | null,
): DesktopPlayerShortcut | null {
  if (event.defaultPrevented || event.altKey || event.metaKey) return null;
  if (isInteractiveTarget(target)) return null;

  if (event.code === 'Space' && !event.ctrlKey) return 'toggle';
  if (event.code === 'ArrowRight' && event.ctrlKey) return 'next';
  if (event.code === 'ArrowLeft' && event.ctrlKey) return 'previous';
  if (event.code === 'ArrowUp' && event.ctrlKey) return 'volume-up';
  if (event.code === 'ArrowDown' && event.ctrlKey) return 'volume-down';
  if (event.code === 'KeyM' && !event.ctrlKey) return 'toggle-mute';
  return null;
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  const raw = target as ClosestTarget | null;
  if (!raw) return false;
  const element = raw.closest ? raw : raw.parentElement;
  if (!element) return false;
  if (element.isContentEditable) return true;
  if (element.closest?.(INTERACTIVE_SELECTOR)) return true;
  const tag = element.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON';
}

export function stepDesktopVolume(volume: number, delta: 0.05 | -0.05): number {
  return Math.min(1, Math.max(0, Math.round((volume + delta) * 20) / 20));
}
