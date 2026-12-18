import { mkdir, open, unlink } from "node:fs/promises";
import type { CloudinaryImages } from "./cloudinary.js";
import { constants } from "node:fs";
import { join, resolve } from "node:path";

export interface MediaStorage {
  write(storageKey: string, bytes: Buffer): Promise<void>;
  read(storageKey: string): Promise<Buffer>;
  remove(storageKey: string): Promise<void>;
  /**
   * Cloudinary, for public website images only (the "media" and "template-defaults" namespaces). Never set on
   * the payment-receipts namespace, so private files cannot reach Cloudinary.
   */
  readonly cloudinary?: CloudinaryImages;
}

/** Storage keys are generated `<uuid>.jpg|png|webp` names; every provider rejects anything else. */
export function assertStorageKey(storageKey: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png|webp)$/u.test(storageKey)) {
    throw new Error("Invalid internal media storage key.");
  }
}

/** Local filesystem provider; keys are generated UUID filenames and never user-supplied paths. */
export function createLocalMediaStorage(rootDirectory: string): MediaStorage {
  const root = resolve(rootDirectory);
  const resolveKey = (storageKey: string): string => {
    assertStorageKey(storageKey);
    const target = resolve(root, storageKey);
    if (target !== join(root, storageKey)) throw new Error("Media key escaped the configured storage directory.");
    return target;
  };

  return {
    async write(storageKey, bytes) {
      const target = resolveKey(storageKey);
      await mkdir(root, { recursive: true, mode: 0o700 });
      const handle = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
      try {
        await handle.writeFile(bytes);
      } catch (error) {
        await handle.close();
        await unlink(target).catch(() => undefined);
        throw error;
      }
      await handle.close();
    },
    async read(storageKey) {
      const target = resolveKey(storageKey);
      const handle = await open(target, constants.O_RDONLY);
      try {
        const stat = await handle.stat();
        if (!stat.isFile()) throw new Error("Stored media is not a regular file.");
        return await handle.readFile();
      } finally {
        await handle.close();
      }
    },
    async remove(storageKey) {
      try {
        await unlink(resolveKey(storageKey));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    },
  };
}
