import { File, Paths } from 'expo-file-system';

export function discardCachedPhoto(uri: string | null) {
  if (!uri || !uri.startsWith(`${Paths.cache.uri.replace(/\/+$/, '')}/`)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The cache file might already have been released by Android.
  }
}
