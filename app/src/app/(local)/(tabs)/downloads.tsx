import { DownloadsScreen } from '@/features/catalog/downloads-screen';
import { Redirect } from 'expo-router';
import { useDownloadSupport } from '@/platform/use-download-support';

export default function DownloadsRoute() {
  const supported = useDownloadSupport();
  if (supported === null) return null;
  return supported ? <DownloadsScreen /> : <Redirect href="/search" />;
}
