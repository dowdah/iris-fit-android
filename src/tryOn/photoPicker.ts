import * as ImagePicker from 'expo-image-picker';

import IrisFit from '../../modules/iris-fit/src/IrisFitModule';
import { toPhotoInput } from '../tryOnInput';
import { normalizePhotoPickerResult } from './photoPickerResult';

export async function pickPhoto() {
  const result = IrisFit.pickTryOnPhoto
    ? await IrisFit.pickTryOnPhoto()
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1 });
  return normalizePhotoPickerResult(result, toPhotoInput);
}

export async function getPendingPhoto() {
  const result = (await IrisFit.getPendingTryOnPhoto?.()) ?? (await ImagePicker.getPendingResultAsync());
  return result ? normalizePhotoPickerResult(result, toPhotoInput) : null;
}

export function subscribeToPendingPhoto(listener: () => void) {
  return IrisFit.getPendingTryOnPhoto ? IrisFit.addListener('onPendingTryOnPhoto', listener) : undefined;
}
