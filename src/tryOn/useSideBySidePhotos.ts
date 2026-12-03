import { useLayoutEffect, useState } from 'react';

import type { PhotoInput, PhotoLens } from './photoSession';
import { photoWorkspace } from './photoWorkspace';
import { createSideBySidePhotoSessions, getSideBySidePhotoStates } from './sideBySidePhotos';

type Snapshots = Parameters<typeof getSideBySidePhotoStates>[0];

export function useSideBySidePhotos(input: PhotoInput | null, targets: readonly PhotoLens[]) {
  const [snapshots, setSnapshots] = useState<Snapshots>(() => new Map());
  const [sessions] = useState(() => createSideBySidePhotoSessions(photoWorkspace, setSnapshots));

  useLayoutEffect(() => {
    sessions.setTargets(input, targets);
  }, [input, sessions, targets]);

  useLayoutEffect(() => () => sessions.dispose(), [sessions]);

  return {
    states: getSideBySidePhotoStates(snapshots, input, targets),
    settleImage: sessions.settleImage,
    retry: sessions.retry,
  };
}
