import { createContext, useContext, type ReactNode } from 'react';
import type { AudiusCatalog } from './catalog/audius';
import type { CatalogDownloadManager } from './catalog/download-manager';

import type {
  Ingestor,
  LibraryRepository,
  PlayerController,
  PlaylistRepository,
  WaveformRepository,
} from '@/core/contracts';

/**
 * Composition seam: screens/components consume services only through this
 * context (contract types only), so the concrete wiring in services.ts can
 * change — or be mocked in tests — without touching any UI.
 */
export interface Services {
  catalog: AudiusCatalog;
  downloads: CatalogDownloadManager;
  library: LibraryRepository;
  playlists: PlaylistRepository;
  waveforms: WaveformRepository;
  ingestor: Ingestor;
  player: PlayerController;
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({
  services,
  children,
}: {
  services: Services;
  children: ReactNode;
}) {
  return (
    <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>
  );
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) {
    throw new Error('useServices must be used inside ServicesProvider.');
  }
  return services;
}
