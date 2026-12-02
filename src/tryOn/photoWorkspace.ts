import IrisFit from '../../modules/iris-fit/src/IrisFitModule';
import { discardCachedPhoto } from '../tryOnInput';
import { createPhotoWorkspace } from './photoSession';

export const photoWorkspace = createPhotoWorkspace({
  render: (...args) => IrisFit.renderTryOn(...args),
  release: (id) => IrisFit.releaseTryOnResult(id),
  discard: discardCachedPhoto,
});
