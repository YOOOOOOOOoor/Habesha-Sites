import assert from "node:assert/strict";
import { test } from "node:test";
import { readSessionCookie, serializeSessionCookie, SESSION_COOKIE_NAME } from "./sessionCookie.js";

test("session cookie parser accepts one valid opaque token and rejects duplicates or malformed values", () => {
  const secret = Buffer.alloc(32, 3).toString("base64url");
  assert.equal(readSessionCookie(`${SESSION_COOKIE_NAME}=${secret}; theme=dark`), secret);
  assert.equal(readSessionCookie(`${SESSION_COOKIE_NAME}=bad`), undefined);
  assert.equal(readSessionCookie(`${SESSION_COOKIE_NAME}=${secret}; ${SESSION_COOKIE_NAME}=${secret}`), undefined);
  assert.equal(readSessionCookie(undefined), undefined);
});

test("production cookie uses the __Host prefix, Secure, HttpOnly, SameSite, root path and expiry", () => {
  const now = new Date("2029-12-29T00:00:00.000Z");
  const expiresAt = new Date("2030-01-01T00:00:00.000Z");
  const cookie = serializeSessionCookie(Buffer.alloc(32, 4).toString("base64url"), expiresAt, {
    name: "__Host-habesha_session",
    secure: true,
    sameSite: "lax",
  }, now);
  assert.match(cookie, /^__Host-habesha_session=/u);
  assert.match(cookie, /; Path=\//u);
  assert.match(cookie, /; HttpOnly/u);
  assert.match(cookie, /; Secure/u);
  assert.match(cookie, /; SameSite=Lax/u);
  assert.match(cookie, /; Max-Age=259200/u);
  assert.match(cookie, /; Expires=Tue, 01 Jan 2030/u);
  assert.doesNotMatch(cookie, /; Domain=/iu);
});

test("cross-site production cookie policy requires SameSite=None and remains Secure", () => {
  const cookie = serializeSessionCookie("a".repeat(43), new Date(Date.now() + 60_000), {
    name: "__Host-habesha_session",
    secure: true,
    sameSite: "none",
  });
  assert.match(cookie, /; Secure/u);
  assert.match(cookie, /; SameSite=None/u);
});

test("cookie max-age reflects the remaining server-side deadline after idle refresh", () => {
  const now = new Date("2030-01-05T00:00:00.000Z");
  const fixedAbsoluteDeadline = new Date("2030-01-06T00:00:00.000Z");
  const cookie = serializeSessionCookie("a".repeat(43), fixedAbsoluteDeadline, {
    name: "habesha_session",
    secure: false,
    sameSite: "lax",
  }, now);
  assert.match(cookie, /; Max-Age=86400/u);
  assert.match(cookie, /; Expires=Sun, 06 Jan 2030/u);
});
