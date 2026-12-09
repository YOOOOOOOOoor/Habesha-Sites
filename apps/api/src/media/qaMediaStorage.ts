import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

type CanonicalizePath = (path: string) => Promise<string>;

async function canonicalizePathAllowingMissingLeaf(path: string): Promise<string> {
  let candidate = resolve(path);
  const missingParts: string[] = [];

  while (true) {
    try {
      const canonicalParent = await realpath(candidate);
      return resolve(canonicalParent, ...missingParts.reverse());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(candidate) === candidate) {
        throw new Error("QA media storage isolation could not be verified.");
      }
      missingParts.push(basename(candidate));
      candidate = dirname(candidate);
    }
  }
}

function containsPath(parent: string, child: string): boolean {
  const pathFromParent = relative(parent, child);
  return pathFromParent === "" || (
    pathFromParent !== ".."
    && !pathFromParent.startsWith(`..${sep}`)
    && !isAbsolute(pathFromParent)
  );
}

/** Fails closed if the QA media root aliases or overlaps the normal media root. */
export async function assertQaMediaStorageIsolated(
  qaStorageDirectory: string,
  normalStorageDirectory: string,
  canonicalize: CanonicalizePath = canonicalizePathAllowingMissingLeaf,
): Promise<void> {
  try {
    const [qaPath, normalPath] = await Promise.all([
      canonicalize(qaStorageDirectory),
      canonicalize(normalStorageDirectory),
    ]);
    if (containsPath(qaPath, normalPath) || containsPath(normalPath, qaPath)) {
      throw new Error("Overlapping storage roots.");
    }
  } catch {
    throw new Error("QA media storage is not isolated from the normal media directory.");
  }
}
