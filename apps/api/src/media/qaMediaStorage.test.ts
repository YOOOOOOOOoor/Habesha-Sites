import assert from "node:assert/strict";
import { test } from "node:test";
import { assertQaMediaStorageIsolated } from "./qaMediaStorage.js";

test("QA media storage accepts distinct sibling roots", async () => {
  await assert.doesNotReject(assertQaMediaStorageIsolated(
    "D:/project/var/qa-media",
    "D:/project/var/media",
  ));
});

test("QA media storage rejects canonical aliases and overlapping roots", async () => {
  const canonicalize = async (path: string) => path === "D:/project/var/qa-media"
    ? "D:/project/var/media"
    : path;
  await assert.rejects(assertQaMediaStorageIsolated(
    "D:/project/var/qa-media",
    "D:/project/var/media",
    canonicalize,
  ), /not isolated/u);
  await assert.rejects(assertQaMediaStorageIsolated(
    "D:/project/var/media/qa",
    "D:/project/var/media",
    async (path) => path,
  ), /not isolated/u);
});

test("QA media storage rejects case-only path aliases on Windows", { skip: process.platform !== "win32" }, async () => {
  await assert.rejects(assertQaMediaStorageIsolated(
    "D:/Project/var/qa-media",
    "d:/project/VAR/QA-MEDIA",
    async (path) => path,
  ), /not isolated/u);
});

test("QA media storage fails closed when canonicalization fails", async () => {
  await assert.rejects(assertQaMediaStorageIsolated(
    "D:/project/var/qa-media",
    "D:/project/var/media",
    async () => { throw new Error("private filesystem diagnostic"); },
  ), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, "QA media storage is not isolated from the normal media directory.");
    assert.equal(error.message.includes("private filesystem diagnostic"), false);
    return true;
  });
});
