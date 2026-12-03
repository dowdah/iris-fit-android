import { File, Paths } from 'expo-file-system';

import { createCommercePersistence, getCommerceStorageFiles } from './cartPersistence';

const commerceStores = new Map<string | undefined, ReturnType<typeof createCommercePersistence>>();

async function readFile(name: string): Promise<string | null> {
  const file = new File(Paths.document, name);
  return file.exists ? file.text() : null;
}

export function createCartStorage(accountId?: string) {
  const saved = commerceStores.get(accountId);
  if (saved) return saved;

  const { slots, legacy } = getCommerceStorageFiles(accountId);
  const storage = createCommercePersistence({
    readSlot: slot => readFile(slots[slot]),
    readLegacyCart: () => legacy === null ? Promise.resolve(null) : readFile(legacy),
    async writeSlot(slot, contents) {
      const name = slots[slot];
      const temporary = new File(Paths.document, `${name}.tmp`);
      const target = new File(Paths.document, name);
      try {
        await temporary.write(contents);
        await temporary.move(target, { overwrite: true });
      } catch (error) {
        // A move can report a cleanup failure after the copy succeeded.
        // Treat it as committed only if the complete intended payload is present.
        if (await readFile(name).catch(() => null) !== contents) throw error;
      } finally {
        try {
          // The source File changes its URI after a successful move.
          const leftover = new File(Paths.document, `${name}.tmp`);
          if (leftover.exists) await leftover.delete();
        } catch {
          // Uncommitted temporary files are never read as snapshots.
        }
      }
    },
  });
  commerceStores.set(accountId, storage);
  return storage;
}
