import assert from "node:assert/strict";
import { test } from "node:test";
import { feedback } from "@/content/feedback";
import { ApiError } from "@/lib/apiClient";
import { failureKind, failureMessage, retryable } from "./notify";

const api = (status: number | undefined, message = "Server says no.", code = "SOME_CODE") => new ApiError(message, { status, code: status === undefined ? "NETWORK_ERROR" : code });

test("failures are sorted by what went wrong", () => {
  assert.equal(failureKind(api(undefined)), "network");
  assert.equal(failureKind(api(401)), "session");
  assert.equal(failureKind(api(403)), "permission");
  assert.equal(failureKind(api(404)), "notFound");
  assert.equal(failureKind(api(413)), "tooLarge");
  assert.equal(failureKind(api(429)), "rateLimited");
  assert.equal(failureKind(api(503)), "server");
  assert.equal(failureKind(api(400)), "validation");
  assert.equal(failureKind(new TypeError("Failed to fetch")), "network");
  assert.equal(failureKind(new Error("odd")), "unknown");
});

test("real connection, session and server problems get plain words; a rejected request keeps the server's explanation", () => {
  assert.equal(failureMessage(api(undefined), "The draft could not be saved."), feedback.errors.network);
  assert.equal(failureMessage(api(500), "The draft could not be saved."), feedback.errors.server);
  assert.equal(failureMessage(api(401)), feedback.errors.session);
  assert.equal(failureMessage(api(409, "Someone else changed this draft.")), "Someone else changed this draft.");
  assert.equal(failureMessage(api(400, "Bad", "HTTP_ERROR"), "The draft could not be saved."), "The draft could not be saved.", "a bare HTTP error falls back to the screen's sentence");
  assert.equal(failureMessage(new Error("odd"), "The draft could not be saved."), "The draft could not be saved.");
});

test("Try again is offered only when repeating the action can help", () => {
  assert.equal(retryable(api(undefined)), true);
  assert.equal(retryable(api(502)), true);
  assert.equal(retryable(api(429)), true);
  assert.equal(retryable(api(400)), false);
  assert.equal(retryable(api(403)), false);
});

test("every toast string lives in the strings module", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./notify.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gmu, ""), /(?:toast\.\w+|notify\.\w+)\("[A-Z]/u, "no hard-coded sentences");
  assert.match(source, /label: feedback\.actions\.retry/u);
  assert.match(source, /containerAriaLabel=\{feedback\.toaster\.label\}/u);
});
