import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env, parseEnvironment, rootEnvPath } from "./env.js";

function findRepositoryRoot(startDirectory: string): string {
  let directory = startDirectory;
  while (true) {
    try {
      const packageJson = JSON.parse(readFileSync(resolve(directory, "package.json"), "utf8")) as { name?: string };
      if (packageJson.name === "habesha-sites") return directory;
    } catch {
      // Continue upward until the repository package manifest is found.
    }
    const parent = resolve(directory, "..");
    if (parent === directory) throw new Error("Could not locate the Habesha Sites repository root.");
    directory = parent;
  }
}

test("loads the root .env location from the API config directory", () => {
  const repositoryRoot = findRepositoryRoot(dirname(fileURLToPath(import.meta.url)));
  assert.equal(rootEnvPath, resolve(repositoryRoot, ".env"));
});

test("uses documented development defaults and validates supplied values", () => {
  const config = parseEnvironment({ NODE_ENV: "development" });
  assert.equal(config.CORS_ORIGIN, "http://localhost:5173");
  assert.equal(config.PORT, 3001);
  assert.equal(config.SHUTDOWN_GRACE_PERIOD_MS, 10_000);
});

test("requires an explicit valid CORS origin in production", () => {
  assert.throws(() => parseEnvironment({ NODE_ENV: "production" }), /CORS_ORIGIN is required in production/);
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "production", CORS_ORIGIN: "*" }),
    /CORS_ORIGIN must be/,
  );
  assert.equal(
    parseEnvironment({ NODE_ENV: "production", CORS_ORIGIN: "https://sites.example.com" }).CORS_ORIGIN,
    "https://sites.example.com",
  );
});

test("requires tests to provide their explicit test origin", () => {
  assert.throws(() => parseEnvironment({ NODE_ENV: "test" }), /CORS_ORIGIN is required in test/);
  assert.equal(env.NODE_ENV, "test");
  assert.equal(env.CORS_ORIGIN, "http://localhost:4173");
});

test("rejects invalid environment configuration", () => {
  assert.throws(() => parseEnvironment({ NODE_ENV: "staging" }), /NODE_ENV must be/);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", PORT: "0" }), /PORT must be/);
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "development", CORS_ORIGIN: "https://example.com/path" }),
    /CORS_ORIGIN must contain only one HTTP or HTTPS origin/,
  );
});
