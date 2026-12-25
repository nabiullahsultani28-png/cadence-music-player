import type { AudioFormat, CatalogTrack } from '../../core/types';

export const AUDIUS_API = 'https://api.audius.co/v1';
const APP_NAME = 'Cadence';
export const CATALOG_PAGE_SIZE = 24;
export const CATALOG_GENRES = ['All music', 'Electronic', 'Hip-Hop/Rap', 'Pop', 'House', 'Ambient', 'Jazz', 'Rock'] as const;

type PublicTrack = {
  id?: unknown; title?: unknown; duration?: unknown; genre?: unknown; permalink?: unknown;
  user?: { name?: unknown }; artwork?: { '480x480'?: unknown; '150x150'?: unknown };
  is_streamable?: boolean; is_stream_gated?: boolean; is_download_gated?: boolean;
  is_downloadable?: boolean; is_available?: boolean; is_delete?: boolean; is_unlisted?: boolean;
  access?: { stream?: boolean; download?: boolean };
  stream_conditions?: unknown; download_conditions?: unknown; allowed_api_keys?: unknown;
  is_original_available?: boolean; orig_filename?: string;
};

/** Exclude private, gated, disabled and key-restricted material before showing play actions. */
export function normalizeAudiusTrack(raw: PublicTrack): CatalogTrack | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[a-zA-Z0-9]{1,32}$/.test(raw.id) ||
    typeof raw.title !== 'string' || !raw.title.trim() || raw.is_streamable !== true ||
    raw.is_stream_gated || raw.stream_conditions || raw.access?.stream === false ||
    raw.is_available === false || raw.is_delete || raw.is_unlisted ||
    (Array.isArray(raw.allowed_api_keys) && raw.allowed_api_keys.length > 0)) return null;
  const artwork = raw.artwork?.['480x480'] ?? raw.artwork?.['150x150'];
  const extension = raw.is_original_available
    ? typeof raw.orig_filename === 'string' ? raw.orig_filename.split('.').pop()?.toLowerCase() : undefined
    : 'mp3';
  const supportedDownload = !!extension && ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus'].includes(extension);
  return {
    provider: 'audius', providerId: raw.id, title: raw.title.trim(),
    artist: typeof raw.user?.name === 'string' ? raw.user.name : 'Unknown artist',
    durationMs: typeof raw.duration === 'number' && Number.isFinite(raw.duration)
      ? Math.max(0, Math.round(raw.duration * 1000)) : 0,
    genre: typeof raw.genre === 'string' ? raw.genre : '',
    artworkUri: typeof artwork === 'string' && artwork.startsWith('https://') ? artwork : null,
    downloadExtension: supportedDownload ? extension as AudioFormat : 'unknown',
    downloadable: supportedDownload && raw.is_downloadable === true && !raw.is_download_gated &&
      !raw.download_conditions && raw.access?.download !== false,
    permalink: typeof raw.permalink === 'string' && raw.permalink.startsWith('/')
      ? `https://audius.co${raw.permalink}` : 'https://audius.co',
  };
}

export function catalogAudioUrl(id: string, purpose: 'stream' | 'download' = 'stream'): string {
  if (!/^[a-zA-Z0-9]{1,32}$/.test(id)) throw new Error('Invalid catalog track.');
  return `${AUDIUS_API}/tracks/${id}/${purpose}?app_name=${APP_NAME}`;
}

export interface CatalogPage { tracks: CatalogTrack[]; hasMore: boolean }

export class AudiusCatalog {
  private readonly cache = new Map<string, { expires: number; page: CatalogPage }>();
  private readonly request: typeof fetch;
  constructor(request: typeof fetch = globalThis.fetch) { this.request = request; }

  async browse(term: string, genre: string, offset = 0, signal?: AbortSignal): Promise<CatalogPage> {
    const query = term.trim().slice(0, 200);
    const params = new URLSearchParams({ app_name: APP_NAME, limit: String(CATALOG_PAGE_SIZE), offset: String(offset) });
    if (query) params.set('query', query);
    if (genre && genre !== 'All music') params.set('genre', genre);
    const path = `/tracks/${query ? 'search' : 'trending'}?${params}`;
    const cached = this.cache.get(path);
    if (cached && cached.expires > Date.now()) return cached.page;
    const data = await this.json(path, signal);
    if (!Array.isArray(data)) throw new Error('The music catalog returned an unexpected response.');
    const page = { tracks: data.map(normalizeAudiusTrack).filter((track): track is CatalogTrack => track !== null),
      hasMore: data.length >= CATALOG_PAGE_SIZE };
    if (this.cache.size >= 24) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(path, { expires: Date.now() + 120_000, page });
    return page;
  }

  async getTrack(id: string, signal?: AbortSignal): Promise<CatalogTrack> {
    catalogAudioUrl(id); // validate before building a path
    const raw = await this.json(`/tracks/${id}?app_name=${APP_NAME}`, signal);
    const track = normalizeAudiusTrack(raw as PublicTrack);
    if (!track) throw new Error('This track is no longer available for public playback.');
    return track;
  }

  private async json(path: string, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 18_000);
    try {
      // Browser fetch requires Window as its receiver; a class-method call
      // otherwise throws "Illegal invocation" before any request is sent.
      const response = await this.request.call(globalThis, `${AUDIUS_API}${path}`, { signal: controller.signal });
      if (!response.ok) throw new Error(response.status === 429
        ? 'The music catalog is busy. Please try again shortly.'
        : 'The music catalog is unavailable. Please try again.');
      return (await response.json() as { data: unknown }).data;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (controller.signal.aborted) throw new Error('The catalog took too long to respond. Please retry.');
      if (error instanceof TypeError) throw new Error('Could not connect to Audius. Check your connection and try again.');
      throw error instanceof Error ? error : new Error('Could not connect to the music catalog.');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
    }
  }
}
