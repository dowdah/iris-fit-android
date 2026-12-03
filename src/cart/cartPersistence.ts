import { parsePersistedCart } from './cartLogic';
import {
  EMPTY_COMMERCE_SNAPSHOT,
  parseCommerceSnapshot,
  type CommerceSnapshot,
  type PersistedCommerceSnapshot,
} from './cartCommerce';

type Slot = 0 | 1;

export function getCommerceStorageFiles(accountId?: string): {
  slots: readonly [string, string];
  legacy: string | null;
} {
  if (accountId === undefined) {
    return {
      slots: ['irisfit-commerce-0.json', 'irisfit-commerce-1.json'],
      legacy: 'irisfit-cart.json',
    };
  }
  const namespace = accountId.replace(/[^a-zA-Z0-9-]/g, character =>
    `_${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const prefix = `irisfit-account-${namespace}-commerce`;
  return { slots: [`${prefix}-0.json`, `${prefix}-1.json`], legacy: null };
}

type Storage = {
  readSlot: (slot: Slot) => Promise<string | null>;
  readLegacyCart: () => Promise<string | null>;
  writeSlot: (slot: Slot, contents: string) => Promise<void>;
};

export function createCommercePersistence(storage: Storage) {
  let revision = 0;
  let queued: CommerceSnapshot | null = null;
  let flushing: Promise<void> | null = null;
  let committing: Promise<void> | null = null;
  let loading: Promise<CommerceSnapshot> | null = null;

  async function readSnapshot(): Promise<CommerceSnapshot> {
    const [first, second] = await Promise.all([storage.readSlot(0), storage.readSlot(1)]);
    let latest: PersistedCommerceSnapshot | null = null;
    for (const [slot, raw] of [first, second].entries()) {
      if (raw === null) continue;
      const snapshot = parseCommerceSnapshot(raw);
      if (snapshot && snapshot.revision % 2 === slot && (!latest || snapshot.revision > latest.revision)) {
        latest = snapshot;
      }
    }

    if (latest) {
      revision = latest.revision;
      return {
        items: latest.items,
        profileName: latest.profileName,
        orders: latest.orders,
        addresses: latest.addresses,
        defaultAddressId: latest.defaultAddressId,
        favoriteProductIds: latest.favoriteProductIds,
      };
    }
    if (first !== null || second !== null) throw new Error('Commerce data could not be read');

    revision = 0;
    const legacy = await storage.readLegacyCart();
    return legacy === null
      ? EMPTY_COMMERCE_SNAPSHOT
      : { ...EMPTY_COMMERCE_SNAPSHOT, items: parsePersistedCart(legacy) };
  }

  async function persist(snapshot: CommerceSnapshot) {
    // Expo deletes an overwritten destination before renaming. Alternate slots
    // so an interrupted write cannot delete the most recently committed data.
    const nextRevision = revision + 1;
    await storage.writeSlot(nextRevision % 2 === 0 ? 0 : 1, JSON.stringify({
      version: 3,
      revision: nextRevision,
      ...snapshot,
    }));
    revision = nextRevision;
  }

  async function flushCartUpdates() {
    while (queued !== null) {
      const snapshot = queued;
      queued = null;
      // Cart editing remains optimistic. A later write carries the complete
      // snapshot, and checkout itself always awaits a durable write.
      await persist(snapshot).catch(() => {});
    }
    flushing = null;
  }

  return {
    load() {
      loading ??= (async () => {
        if (committing) await committing.catch(() => {});
        if (flushing) await flushing;
        return readSnapshot();
      })().finally(() => { loading = null; });
      return loading;
    },
    enqueueCartUpdate(snapshot: CommerceSnapshot) {
      queued = snapshot;
      if (flushing) return;
      flushing = flushCartUpdates();
    },
    commit(snapshot: CommerceSnapshot) {
      const previousCommit = committing;
      const write = (async () => {
        if (previousCommit) await previousCommit.catch(() => {});
        if (flushing) await flushing;
        await persist(snapshot);
      })();
      committing = write;
      return write.finally(() => {
        if (committing === write) committing = null;
      });
    },
  };
}
