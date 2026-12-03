import type { TryOnPhoto, TryOnResult } from '../../modules/iris-fit/src/IrisFitModule';

export type PhotoInput = { uri: string; ownership: 'external' | 'temporary' };
export type PhotoLens = { uri: string; cacheKey: string; productId?: string };

function sameLens(current: PhotoLens | null, next: PhotoLens | null) {
  return current?.cacheKey === next?.cacheKey && current?.productId === next?.productId;
}

type PhotoRequest = {
  input: PhotoInput;
  releaseInput: () => void;
  lens: PhotoLens | null;
  resetView: boolean;
  replacementFailure?: string;
};

type PhotoPreview = { request: PhotoRequest; photo: TryOnPhoto; startedAt: number };

export type PhotoSessionState = {
  preview: PhotoPreview | null;
  candidate: PhotoPreview | null;
  loading: boolean;
  notice: string | null;
};

type PhotoOperations = {
  render: (uri: string, textureUri: string, cacheKey: string) => Promise<TryOnResult>;
  release: (resultId: string) => Promise<void>;
  discard: (uri: string) => void;
};

type PhotoSessionEvents = {
  onChange: (state: PhotoSessionState) => void;
  onCommit: (preview: PhotoPreview) => void;
  describeFailure: (result: Exclude<TryOnResult, { status: 'ok' }>) => string;
};

// The native renderer is shared. Order input deletion and result release with native renders.
export function createPhotoWorkspace(operations: PhotoOperations) {
  let work: Promise<unknown> = Promise.resolve();
  const ownedInputs = new Map<string, number>();

  function enqueue<T>(task: () => T | Promise<T>) {
    const next = work.then(task);
    work = next.catch(() => {});
    return next;
  }

  function retain(input: PhotoInput) {
    if (input.ownership === 'external') return () => {};
    const { uri } = input;
    ownedInputs.set(uri, (ownedInputs.get(uri) ?? 0) + 1);
    return () => {
      void enqueue(() => {
        const remaining = (ownedInputs.get(uri) ?? 1) - 1;
        if (remaining > 0) ownedInputs.set(uri, remaining);
        else {
          ownedInputs.delete(uri);
          operations.discard(uri);
        }
      });
    };
  }

  function createSession({ onChange, onCommit, describeFailure }: PhotoSessionEvents, notice: string | null) {
    let lens: PhotoLens | null = null;
    let pending: PhotoRequest | null = null;
    let state: PhotoSessionState = { preview: null, candidate: null, loading: false, notice };

    function setState(patch: Partial<PhotoSessionState>) {
      state = { ...state, ...patch };
      onChange(state);
    }

    function releasePreview(preview: PhotoPreview | null) {
      if (preview) void enqueue(() => operations.release(preview.photo.resultId));
    }

    function requestPhoto(input: PhotoInput, resetView: boolean, replacementFailure?: string) {
      const request = { input, releaseInput: retain(input), lens, resetView, replacementFailure };
      pending?.releaseInput();
      pending = request;
      releasePreview(state.candidate);
      if (!lens) {
        setState({
          candidate: null, loading: false,
          notice: replacementFailure ?? describeFailure({ status: 'error', code: 'lens-not-ready' }),
        });
        return;
      }

      const texture = lens;
      const startedAt = performance.now();
      setState({ candidate: null, loading: true, notice: null });
      void enqueue(async () => {
        if (pending !== request) return;
        let result: TryOnResult;
        try {
          result = await operations.render(input.uri, texture.uri, texture.cacheKey);
        } catch {
          result = { status: 'error', code: 'module-unavailable' };
        }
        if (pending !== request) {
          if (result.status === 'ok') await operations.release(result.resultId);
        } else if (result.status === 'ok') {
          setState({ candidate: { request, photo: result, startedAt } });
        } else {
          fail(request, describeFailure(result));
        }
      });
    }

    function fail(request: PhotoRequest, message: string) {
      pending = null;
      request.releaseInput();
      const previous = state.preview?.request;
      // Refresh the old photo when a replacement fails after the active texture changed.
      if (previous && lens && previous.input.uri !== request.input.uri && !sameLens(previous.lens, lens)) {
        requestPhoto(previous.input, false, message);
        return;
      }
      releasePreview(state.candidate);
      setState({ candidate: null, loading: false, notice: message });
    }

    function setLens(next: PhotoLens | null) {
      if (sameLens(lens, next)) {
        lens = next;
        return;
      }
      lens = next;
      const preview = state.preview?.request;
      if (preview && sameLens(preview.lens, lens) && (!pending || !pending.resetView)) {
        pending?.releaseInput();
        pending = null;
        releasePreview(state.candidate);
        setState({ candidate: null, loading: false, notice: null });
      } else if (pending) {
        requestPhoto(pending.input, pending.resetView, pending.replacementFailure);
      } else if (preview) {
        requestPhoto(preview.input, false);
      }
    }

    function settleImages(resultId: string, loaded: boolean) {
      const candidate = state.candidate;
      if (!candidate || candidate.photo.resultId !== resultId || candidate.request !== pending) return;
      if (!loaded) {
        fail(candidate.request, candidate.request.resetView
          ? '无法载入试戴预览，请重新选图。'
          : '无法载入这款镜片的试戴效果。');
        return;
      }

      const previous = state.preview;
      pending = null;
      onCommit(candidate);
      setState({
        preview: candidate, candidate: null, loading: false,
        notice: candidate.request.replacementFailure ?? null,
      });
      releasePreview(previous);
      previous?.request.releaseInput();
    }

    function clear(notify = true) {
      pending?.releaseInput();
      pending = null;
      releasePreview(state.candidate);
      releasePreview(state.preview);
      state.preview?.request.releaseInput();
      state = { preview: null, candidate: null, loading: false, notice: null };
      if (notify) onChange(state);
    }

    return {
      setLens, settleImages, clear,
      choose: (input: PhotoInput) => requestPhoto(input, true),
      retryLens: () => {
        if (lens && !pending && state.preview) requestPhoto(state.preview.request.input, false);
      },
      setNotice: (notice: string | null) => setState({ notice }),
    };
  }

  return { createSession, discard: (input: PhotoInput) => retain(input)(), whenIdle: () => work };
}
