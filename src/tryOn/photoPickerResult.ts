import type { PhotoInput } from './photoSession';

export type PhotoPickerOutcome =
  | { status: 'selected'; input: PhotoInput }
  | { status: 'canceled' }
  | { status: 'error' };

type PickerResult = { canceled: boolean; assets: readonly { uri: string }[] | null } | { code: string };

export function normalizePhotoPickerResult(
  result: PickerResult,
  toInput: (uri: string) => PhotoInput,
): PhotoPickerOutcome {
  if (!('canceled' in result)) return { status: 'error' };
  if (result.canceled) return { status: 'canceled' };
  const uri = result.assets?.[0]?.uri;
  return uri ? { status: 'selected', input: toInput(uri) } : { status: 'error' };
}
