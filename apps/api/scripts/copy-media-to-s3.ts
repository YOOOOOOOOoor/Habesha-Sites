/**
 * One-off copy of local media (MEDIA_STORAGE_DIR, default var/media) into the
 * S3-compatible bucket configured by MEDIA_STORAGE_DRIVER=s3 and S3_* settings.
 *
 *   npm run media:copy-to-s3 --workspace=@habesha/api -- --dry-run
 *   npm run media:copy-to-s3 --workspace=@habesha/api
 *   ... -- --source D:/backups/media     (copy from another local media root)
 *
 * --dry-run lists what would be uploaded and never contacts the bucket.
 * Objects that already exist are left untouched, so the copy can be re-run.
 * Database rows are not read or changed: storage keys are the same in both providers.
 */
import { resolve } from "node:path";
import { env } from "../src/config/env.js";
import { copyPlannedMedia, planMediaCopy } from "../src/media/mediaBucketCopy.js";
import { createS3Client } from "../src/media/s3MediaStorage.js";

function parseArguments(argv: string[]) {
  let dryRun = false;
  let source: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--dry-run") dryRun = true;
    else if (argument === "--source") {
      source = argv[index + 1];
      if (!source) throw new Error("--source needs a directory.");
      index += 1;
    } else if (argument === "--help" || argument === "-h") {
      console.info("Usage: copy-media-to-s3 [--dry-run] [--source <media root>]");
      process.exit(0);
    } else throw new Error(`Unknown argument: ${argument}`);
  }
  return { dryRun, source };
}

async function main() {
  const { dryRun, source } = parseArguments(process.argv.slice(2));
  if (env.HABESHA_RUNTIME_MODE === "qa") throw new Error("Refusing to run in QA mode.");
  const settings = env.MEDIA_STORAGE;
  if (settings.driver !== "s3" && !dryRun) {
    throw new Error("Set MEDIA_STORAGE_DRIVER=s3 and the S3_* settings before copying (or use --dry-run).");
  }
  const sourceRoot = resolve(source ?? env.STANDARD_MEDIA_STORAGE_DIR);
  const keyPrefix = settings.driver === "s3" ? settings.keyPrefix : "";
  const plan = await planMediaCopy(sourceRoot, keyPrefix);

  console.info(`Source: ${sourceRoot}`);
  console.info(settings.driver === "s3"
    ? `Target: bucket "${settings.bucket}"${settings.endpoint ? ` at ${settings.endpoint}` : ""}, key prefix "${settings.keyPrefix}"`
    : "Target: not configured (MEDIA_STORAGE_DRIVER is local); keys shown without S3_KEY_PREFIX.");
  for (const skipped of plan.skipped) console.info(`skip     ${skipped} (not a generated media file)`);

  if (dryRun) {
    for (const file of plan.files) console.info(`would copy ${file.sourcePath} -> ${file.objectKey}`);
    console.info(`Dry run: ${plan.files.length} file(s) would be checked and copied if missing; ${plan.skipped.length} skipped. Nothing was uploaded.`);
    return;
  }
  if (settings.driver !== "s3") return;

  const client = createS3Client(settings);
  try {
    const result = await copyPlannedMedia(plan, client, settings.bucket, (line) => console.info(line));
    console.info(`Done: ${result.copied} copied, ${result.alreadyPresent} already present, ${result.failed.length} failed, ${plan.skipped.length} skipped.`);
    if (result.failed.length > 0) process.exitCode = 1;
  } finally {
    client.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
