export function supportsDownloads(platform: string, desktop: boolean): boolean {
  return platform !== 'web' || desktop;
}
