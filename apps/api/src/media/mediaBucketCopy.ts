import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { assertStorageKey } from "./mediaStorage.js";
import { localNamespaceDirectory, MEDIA_NAMESPACES, s3NamespacePrefix, type MediaNamespace } from "./configuredMediaStorage.js";

export interface PlannedMediaCopy {
  namespace: MediaNamespace;
  storageKey: string;
  sourcePath: string;
  objectKey: string;
}

export interface MediaCopyPlan {
  files: PlannedMediaCopy[];
  /** Entries that are not generated media files (ignored, never uploaded). */
  skipped: string[];
}

export interface MediaCopyClient {
  send(command: HeadObjectCommand | PutObjectCommand): Promise<unknown>;
}

export interface MediaCopyResult {
  copied: number;
  alreadyPresent: number;
  failed: { objectKey: string; message: string }[];
}

const NAMESPACE_DIRECTORIES = new Set<string>(MEDIA_NAMESPACES.filter((namespace) => namespace !== "media"));
const CONTENT_TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

function isStorageKey(name: string): boolean {
  try {
    assertStorageKey(name);
    return true;
  } catch {
    return false;
  }
}

async function listDirectory(directory: string) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Lists the generated media files under a local media root, mapped to their bucket keys. */
export async function planMediaCopy(rootDirectory: string, keyPrefix: string): Promise<MediaCopyPlan> {
  const files: PlannedMediaCopy[] = [];
  const skipped: string[] = [];
  for (const namespace of MEDIA_NAMESPACES) {
    const directory = localNamespaceDirectory(rootDirectory, namespace);
    for (const entry of await listDirectory(directory)) {
      const sourcePath = join(directory, entry.name);
      if (namespace === "media" && entry.isDirectory() && NAMESPACE_DIRECTORIES.has(entry.name)) continue;
      if (!entry.isFile() || !isStorageKey(entry.name)) {
        skipped.push(sourcePath);
        continue;
      }
      files.push({ namespace, storageKey: entry.name, sourcePath, objectKey: `${s3NamespacePrefix(keyPrefix, namespace)}${entry.name}` });
    }
  }
  files.sort((left, right) => left.objectKey.localeCompare(right.objectKey));
  return { files, skipped: skipped.sort() };
}

function isMissing(error: unknown): boolean {
  const candidate = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } } | undefined;
  return candidate?.name === "NotFound" || candidate?.name === "NoSuchKey" || candidate?.$metadata?.httpStatusCode === 404;
}

/**
 * Uploads planned files that are not already in the bucket. Existing objects are
 * never overwritten, so the copy can be re-run safely after a partial failure.
 */
export async function copyPlannedMedia(
  plan: MediaCopyPlan,
  client: MediaCopyClient,
  bucket: string,
  onProgress: (line: string) => void = () => undefined,
): Promise<MediaCopyResult> {
  const result: MediaCopyResult = { copied: 0, alreadyPresent: 0, failed: [] };
  for (const file of plan.files) {
    try {
      try {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: file.objectKey }));
        result.alreadyPresent += 1;
        onProgress(`exists   ${file.objectKey}`);
        continue;
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
      const bytes = await readFile(file.sourcePath);
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: file.objectKey,
        Body: bytes,
        ContentLength: bytes.length,
        ContentType: CONTENT_TYPES[file.storageKey.slice(file.storageKey.lastIndexOf(".") + 1)],
      }));
      result.copied += 1;
      onProgress(`copied   ${file.objectKey}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.failed.push({ objectKey: file.objectKey, message });
      onProgress(`FAILED   ${file.objectKey}: ${message}`);
    }
  }
  return result;
}
