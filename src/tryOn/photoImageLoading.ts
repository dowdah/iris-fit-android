export function createPhotoImageLoading() {
  const loaded = { original: false, preview: false };
  let settled = false;

  return (layer: keyof typeof loaded, success: boolean): boolean | undefined => {
    if (settled || loaded[layer]) return;
    loaded[layer] = success;
    settled = !success || (loaded.original && loaded.preview);
    if (settled) return success;
  };
}
