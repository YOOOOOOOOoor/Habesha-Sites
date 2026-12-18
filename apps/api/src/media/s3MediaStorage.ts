import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { assertStorageKey, type MediaStorage } from "./mediaStorage.js";

/** The subset of S3Client the media provider uses; tests pass a fake. */
export interface S3MediaClient {
  send(command: PutObjectCommand | GetObjectCommand | DeleteObjectCommand): Promise<unknown>;
}

export interface S3ClientSettings {
  endpoint?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export interface S3MediaStorageOptions {
  client: S3MediaClient;
  bucket: string;
  /** Full key prefix for this namespace, ending in "/", e.g. "prod/template-defaults/". */
  keyPrefix: string;
}

const CONTENT_TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Creates an S3 client that works with AWS and S3-compatible providers (custom endpoint, path-style). */
export function createS3Client(settings: S3ClientSettings): S3Client {
  return new S3Client({
    region: settings.region,
    endpoint: settings.endpoint,
    forcePathStyle: settings.forcePathStyle,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
    // Several S3-compatible providers reject the newer default checksum headers.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

function isMissingObject(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; Code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return candidate.name === "NoSuchKey"
    || candidate.name === "NotFound"
    || candidate.Code === "NoSuchKey"
    || candidate.$metadata?.httpStatusCode === 404;
}

/** Same shape the filesystem provider throws, so callers keep mapping a missing object to 404. */
function missingObjectError(): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error("Stored media was not found.");
  error.code = "ENOENT";
  return error;
}

async function readBody(body: unknown): Promise<Buffer> {
  if (body && typeof body === "object" && "transformToByteArray" in body && typeof body.transformToByteArray === "function") {
    return Buffer.from(await (body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray());
  }
  throw new Error("Stored media response did not contain a readable body.");
}

/**
 * Private S3-compatible provider. Objects are never public: bytes are read
 * server-side and served through the existing authorized media routes.
 */
export function createS3MediaStorage({ client, bucket, keyPrefix }: S3MediaStorageOptions): MediaStorage {
  if (keyPrefix && !keyPrefix.endsWith("/")) throw new Error("S3 media key prefix must end with a slash.");
  const objectKey = (storageKey: string): string => {
    assertStorageKey(storageKey);
    return `${keyPrefix}${storageKey}`;
  };

  return {
    async write(storageKey, bytes) {
      const key = objectKey(storageKey);
      const extension = storageKey.slice(storageKey.lastIndexOf(".") + 1);
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentLength: bytes.length,
        ContentType: CONTENT_TYPES[extension],
      }));
    },
    async read(storageKey) {
      const key = objectKey(storageKey);
      let response: unknown;
      try {
        response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      } catch (error) {
        if (isMissingObject(error)) throw missingObjectError();
        throw error;
      }
      return readBody((response as { Body?: unknown }).Body);
    },
    async remove(storageKey) {
      const key = objectKey(storageKey);
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      } catch (error) {
        if (!isMissingObject(error)) throw error;
      }
    },
  };
}
