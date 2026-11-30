import type { EyeBounds, TryOnPhoto } from '../modules/iris-fit/src/IrisFitModule';

type PhotoGeometry = Pick<TryOnPhoto, 'width' | 'height' | 'eyeBounds'>;

export function getEyeDetailCrop({ width, height, eyeBounds }: PhotoGeometry): EyeBounds | null {
  if (!eyeBounds) return null;
  const { left, top, right, bottom } = eyeBounds;
  if (
    ![width, height, left, top, right, bottom].every(Number.isFinite) ||
    left < 0 || top < 0 || right > width || bottom > height || right <= left || bottom <= top
  ) return null;

  // Pad the validated eyelid bounds, then widen the view to a comfortable two-eye crop.
  // If a tilted/edge-aligned face needs a different aspect ratio, both eyes still stay in frame.
  const paddedWidth = (right - left) * 1.58;
  const paddedHeight = (bottom - top) * 2.5;
  const aspect = 16 / 9;
  const cropWidth = Math.min(width, Math.max(paddedWidth, paddedHeight * aspect));
  const cropHeight = Math.min(height, Math.max(paddedHeight, cropWidth / aspect));
  if (cropWidth >= width * 0.95 && cropHeight >= height * 0.95) return null;
  const x = Math.max(0, Math.min(width - cropWidth, (left + right - cropWidth) / 2));
  const y = Math.max(0, Math.min(height - cropHeight, (top + bottom - cropHeight) / 2));
  return { left: x, top: y, right: x + cropWidth, bottom: y + cropHeight };
}
