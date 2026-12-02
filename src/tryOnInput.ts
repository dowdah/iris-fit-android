import { File, Paths } from 'expo-file-system';

import type { PhotoInput } from './tryOn/photoSession';

export function toPhotoInput(uri: string): PhotoInput {
  const cachePrefix = `${Paths.cache.uri.replace(/\/+$/, '')}/`;
  const relative = uri.startsWith(cachePrefix) ? uri.slice(cachePrefix.length) : '';
  const isTemporary = !!relative && !relative.split('/').some((part) => part === '..' || part === '.')
    && !/%(?:2e|2f|5c)/i.test(relative);
  return { uri, ownership: isTemporary ? 'temporary' : 'external' };
}

export function discardCachedPhoto(uri: string | null) {
  if (!uri || toPhotoInput(uri).ownership !== 'temporary') return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The cache file might already have been released by Android.
  }
}
