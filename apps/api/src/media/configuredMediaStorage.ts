import { resolve } from "node:path";
import { env, type MediaStorageSettings } from "../config/env.js";
import { createLocalMediaStorage, type MediaStorage } from "./mediaStorage.js";
import { createS3Client, createS3MediaStorage, type S3MediaClient } from "./s3MediaStorage.js";

/**
 * Media is kept in three separate namespaces. Locally they are MEDIA_STORAGE_DIR
 * and two subfolders; in a bucket each has its own key prefix.
 */
export type MediaNamespace = "media" | "template-defaults" | "payment-receipts";

export const MEDIA_NAMESPACES: readonly MediaNamespace[] = ["media", "template-defaults", "payment-receipts"];

/** Local subfolder for a namespace ("" for the root media namespace). */
export function localNamespaceDirectory(rootDirectory: string, namespace: MediaNamespace): string {
  return namespace === "media" ? resolve(rootDirectory) : resolve(rootDirectory, namespace);
}

/** Bucket key prefix for a namespace, under the configured S3_KEY_PREFIX. */
export function s3NamespacePrefix(keyPrefix: string, namespace: MediaNamespace): string {
  return `${keyPrefix}${namespace}/`;
}

let sharedS3Client: S3MediaClient | undefined;

function s3ClientFor(settings: Extract<MediaStorageSettings, { driver: "s3" }>): S3MediaClient {
  sharedS3Client ??= createS3Client(settings);
  return sharedS3Client;
}

export function createMediaStorageFromSettings(
  namespace: MediaNamespace,
  settings: MediaStorageSettings,
  localRootDirectory: string,
  client?: S3MediaClient,
): MediaStorage {
  if (settings.driver === "local") return createLocalMediaStorage(localNamespaceDirectory(localRootDirectory, namespace));
  return createS3MediaStorage({
    client: client ?? s3ClientFor(settings),
    bucket: settings.bucket,
    keyPrefix: s3NamespacePrefix(settings.keyPrefix, namespace),
  });
}

/** The storage provider selected by MEDIA_STORAGE_DRIVER for one namespace. */
export function createConfiguredMediaStorage(namespace: MediaNamespace): MediaStorage {
  return createMediaStorageFromSettings(namespace, env.MEDIA_STORAGE, env.MEDIA_STORAGE_DIR);
}
