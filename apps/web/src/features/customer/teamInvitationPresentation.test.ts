import assert from "node:assert/strict";
import test from "node:test";
import { copyTeamInvitationLink, invitationCountdown } from "./teamInvitationPresentation.js";

test("invitation countdown uses the stored expiry without resetting and becomes expired at the boundary", () => {
  const expiresAt = "2027-01-02T03:04:05.000Z";
  assert.deepEqual(invitationCountdown(expiresAt, Date.parse("2027-01-01T02:03:04.000Z")), { expired: false, label: "1d 01h 01m 01s" });
  assert.deepEqual(invitationCountdown(expiresAt, Date.parse("2027-01-02T02:04:05.000Z")), { expired: false, label: "1h 00m 00s" });
  assert.deepEqual(invitationCountdown(expiresAt, Date.parse("2027-01-02T03:03:05.000Z")), { expired: false, label: "1m 00s" });
  assert.deepEqual(invitationCountdown(expiresAt, Date.parse(expiresAt)), { expired: true, label: "Expired" });
});

test("copy action copies the retrieved original invitation URL and reports failure", async () => {
  const original = "https://habesha.test/customer/invitations#original-token";
  let copied = "";
  assert.equal(await copyTeamInvitationLink(original, async (value) => { copied = value; }), true);
  assert.equal(copied, original);
  assert.equal(await copyTeamInvitationLink(original, async () => { throw new Error("clipboard unavailable"); }), false);
});
