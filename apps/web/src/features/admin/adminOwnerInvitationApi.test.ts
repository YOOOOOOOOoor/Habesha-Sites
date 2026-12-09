import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { apiClient } from "@/lib/apiClient";
import { fetchAdminWebsiteOwnership, resendAdminWebsiteOwnerInvitation } from "@/features/admin/adminApi";

const websiteId = "00000000-0000-4000-8000-000000000101";
const invitationId = "00000000-0000-4000-8000-000000000102";
const pendingInvitation = {
  id: invitationId,
  email: "owner@example.test",
  displayName: "Jpi",
  status: "pending",
  createdAt: "2026-11-17T12:25:37.000Z",
  expiresAt: "2026-11-24T12:25:37.000Z",
  acceptedAt: null,
  acceptedByUserId: null,
};

test("Owner panel loads a pending invitation from the API success envelope", async () => {
  const stub = mock.method(apiClient, "get", async (url: string) => {
    assert.equal(url, `/admin/websites/${websiteId}/owner-invitations`);
    return { data: { success: true, data: { websiteId, assignment: null, invitations: [pendingInvitation] } } } as never;
  });
  try {
    const result = await fetchAdminWebsiteOwnership(websiteId);
    assert.deepEqual(result.invitations, [pendingInvitation]);
  } finally { stub.mock.restore(); }
});

test("Owner invitation resend unwraps and validates the replacement invitation response", async () => {
  const replacement = { ...pendingInvitation, id: "00000000-0000-4000-8000-000000000103" };
  const stub = mock.method(apiClient, "post", async (url: string) => {
    assert.equal(url, `/admin/websites/${websiteId}/owner-invitations/${invitationId}/resend`);
    return { data: { success: true, data: { invitation: replacement, delivery: "manual_share", invitationUrl: "https://example.test/customer/owner-invitations#opaque-token" } } } as never;
  });
  try {
    const result = await resendAdminWebsiteOwnerInvitation(websiteId, invitationId);
    assert.equal(result.invitation.id, replacement.id);
    assert.equal(result.delivery, "manual_share");
    assert.match(result.invitationUrl!, /#opaque-token$/u);
  } finally { stub.mock.restore(); }
});
