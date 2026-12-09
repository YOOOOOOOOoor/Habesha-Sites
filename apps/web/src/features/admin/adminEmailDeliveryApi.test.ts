import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { apiClient } from "@/lib/apiClient";
import { fetchAdminEmailDeliveries, reconcileAdminEmailDelivery, requestAdminEmailDeliveryResend } from "@/features/admin/adminApi";

const deliveryId = "ab2410a2-f24a-492f-98b3-69ecdc994561";
const actionId = "bc321d39-40d5-42f9-a40c-f792b3298ec1";
const summary = { id: deliveryId, notificationId: "8f7bd6a8-6a03-43a4-a066-f240b2911aee", resendOfDeliveryId: null, customer: { id: "2f7f9c72-8393-4c0b-99a3-48f238c320ab", displayName: "Customer", email: "customer@example.test" }, notificationType: "payment_submitted", status: "uncertain", createdAt: "2026-11-20T10:00:00.000Z", lastAttemptAt: null, attemptCount: 1, providerMessageId: null, errorCode: "SMTP_OUTCOME_UNKNOWN", safeError: "SMTP acceptance could not be confirmed." };

test("email delivery API validates paginated filter parameters and response", async () => {
  const stub = mock.method(apiClient, "get", async (url: string, config?: { params?: unknown }) => {
    assert.equal(url, "/admin/email-deliveries");
    assert.deepEqual(config?.params, { status: "uncertain", q: "customer@example.test", limit: 10, offset: 20 });
    return { data: { success: true, data: { deliveries: [summary], total: 1, limit: 10, offset: 20 } } } as never;
  });
  try { const result = await fetchAdminEmailDeliveries({ status: "uncertain", q: "customer@example.test", limit: 10, offset: 20 }); assert.equal(result.deliveries[0]?.status, "uncertain"); assert.equal(result.offset, 20); }
  finally { stub.mock.restore(); }
});

test("reconciliation and resend API validate evidence, reason, and explicit duplicate-risk acknowledgement", async () => {
  const postStub = mock.method(apiClient, "post", async (url: string, body: unknown) => {
    assert.equal(url, `/admin/email-deliveries/${deliveryId}${url.endsWith("/resend") ? "/resend" : "/reconciliation"}`);
    if (url.endsWith("/resend")) assert.deepEqual(body, { reason: "Verified provider logs", acknowledgeDuplicateRisk: true });
    else assert.deepEqual(body, { decision: "confirmed_accepted", reason: "Provider accepted the message", evidenceReference: "MAIL-LOG-1" });
    return { data: { success: true, data: { deliveryId, status: url.endsWith("/resend") ? "uncertain" : "accepted", resendDeliveryId: url.endsWith("/resend") ? "bc3d093a-0ea6-4ce2-94d7-3b0e69ebc5d2" : null, actionId } } } as never;
  });
  try {
    assert.equal((await reconcileAdminEmailDelivery(deliveryId, { decision: "confirmed_accepted", reason: "Provider accepted the message", evidenceReference: "MAIL-LOG-1" })).status, "accepted");
    assert.ok((await requestAdminEmailDeliveryResend(deliveryId, { reason: "Verified provider logs", acknowledgeDuplicateRisk: true })).resendDeliveryId);
    await assert.rejects(requestAdminEmailDeliveryResend(deliveryId, { reason: "No acknowledgement", acknowledgeDuplicateRisk: false as true }));
  } finally { postStub.mock.restore(); }
});

test("confirmed decisions cannot omit external evidence", async () => {
  await assert.rejects(reconcileAdminEmailDelivery(deliveryId, { decision: "confirmed_not_accepted", reason: "Evidence reviewed" }));
});
