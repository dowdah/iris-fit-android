import type { TryOnPhoto } from '../../modules/iris-fit/src/IrisFitModule';
import type { PhotoInput, PhotoLens, PhotoSessionState, createPhotoWorkspace } from './photoSession';

type Workspace = Pick<ReturnType<typeof createPhotoWorkspace>, 'createSession'>;
type Session = ReturnType<Workspace['createSession']>;

type Snapshot = {
  input: PhotoInput;
  lens: PhotoLens;
  state: PhotoSessionState;
};

type TileSession = {
  input: PhotoInput;
  lens: PhotoLens;
  session: Session;
  state?: PhotoSessionState;
};

export type SideBySidePhotoState = {
  photo?: TryOnPhoto;
  pending: boolean;
  loaded: boolean;
  error?: string;
};

function sameTarget(item: Pick<Snapshot, 'input' | 'lens'>, input: PhotoInput | null, lens?: PhotoLens) {
  return item.input === input && lens?.cacheKey === item.lens.cacheKey && lens.uri === item.lens.uri;
}

export function getSideBySidePhotoStates(
  snapshots: ReadonlyMap<string, Snapshot>,
  input: PhotoInput | null,
  targets: readonly PhotoLens[],
): Readonly<Partial<Record<string, SideBySidePhotoState>>> {
  const result: Partial<Record<string, SideBySidePhotoState>> = Object.create(null);
  if (!input) return result;

  for (const target of targets) {
    const id = target.productId;
    if (!id) continue;
    const snapshot = snapshots.get(id);
    if (!snapshot || !sameTarget(snapshot, input, target)) {
      result[id] = { pending: true, loaded: false };
      continue;
    }

    const { candidate, preview, loading, notice } = snapshot.state;
    result[id] = {
      photo: (candidate ?? preview)?.photo,
      pending: loading || !!candidate,
      loaded: !candidate && !!preview,
      error: notice ? '暂时无法显示此款试戴效果。' : undefined,
    };
  }

  return result;
}

export function createSideBySidePhotoSessions(
  workspace: Workspace,
  onChange: (snapshots: ReadonlyMap<string, Snapshot>) => void,
) {
  const sessions = new Map<string, TileSession>();

  function publish() {
    const snapshots = new Map<string, Snapshot>();
    for (const [id, { input, lens, state }] of sessions) {
      if (state) snapshots.set(id, { input, lens, state });
    }
    onChange(snapshots);
  }

  function setTargets(input: PhotoInput | null, targets: readonly PhotoLens[]) {
    const readyTargets = new Map<string, PhotoLens>();
    if (input) {
      for (const target of targets) {
        if (target.productId) readyTargets.set(target.productId, target);
      }
    }

    let removed = false;
    for (const [id, tile] of sessions) {
      if (sameTarget(tile, input, readyTargets.get(id))) continue;
      sessions.delete(id);
      tile.session.clear(false);
      removed = true;
    }
    if (removed) publish();
    if (!input) return;

    for (const [id, lens] of readyTargets) {
      if (sessions.has(id)) continue;
      const session: Session = workspace.createSession({
        onChange(state) {
          const tile = sessions.get(id);
          if (tile?.session !== session) return;
          tile.state = state;
          publish();
        },
        onCommit() {},
        describeFailure: () => 'comparison-unavailable',
      }, null);
      sessions.set(id, { input, lens, session });
      session.setLens(lens);
      session.choose(input);
    }
  }

  return {
    setTargets,
    settleImage(productId: string, resultId: string, loaded: boolean) {
      sessions.get(productId)?.session.settleImages(resultId, loaded);
    },
    retry(productId: string) {
      const tile = sessions.get(productId);
      if (tile && tile.state?.notice && !tile.state.loading) tile.session.choose(tile.input);
    },
    dispose() {
      for (const tile of sessions.values()) tile.session.clear(false);
      sessions.clear();
    },
  };
}
