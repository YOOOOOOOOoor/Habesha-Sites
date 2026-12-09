import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { apiClient } from "@/lib/apiClient";
import { canReplyToSupport, createCustomerSupportRequest, fetchCustomerSupport, prepareSupportMessage, replyToCustomerSupport, supportCategories, supportStatusPresentation } from "@/features/customer/supportApi";

test("support category and status presentations cover the backend enums", () => {
  assert.deepEqual(supportCategories.map((item) => item.value), ["account", "website", "billing", "technical", "other"]);
  assert.deepEqual(Object.keys(supportStatusPresentation), ["open", "in_progress", "waiting_for_customer", "resolved", "closed"]);
  assert.equal(supportStatusPresentation.waiting_for_customer.label, "Waiting for you");
  assert.equal(supportStatusPresentation.open.className, "border border-border bg-muted text-secondary-foreground");
});

test("support messages reject whitespace and trim valid replies", () => {
  assert.throws(() => prepareSupportMessage(" \n  "), /Enter a message/u);
  assert.deepEqual(prepareSupportMessage("  Please help.  "), { body: "Please help." });
  assert.throws(() => prepareSupportMessage("x".repeat(10001)), /10,000/u);
  assert.equal(canReplyToSupport("resolved"), true);
  assert.equal(canReplyToSupport("closed"), false);
});

test("customer support pagination uses explicit hasNext metadata", async () => {
  const stub = mock.method(apiClient, "get", async (_url: string, config?: { params?: unknown }) => {
    assert.deepEqual(config?.params, { limit: 25, offset: 25 });
    return { data: { success: true, data: { conversations: [], hasNext: false, limit: 25, offset: 25 } } } as never;
  });
  try {
    const result = await fetchCustomerSupport(25, 25);
    assert.equal(result.hasNext, false);
    assert.deepEqual(result.conversations, []);
  } finally { stub.mock.restore(); }
});

test("support request creation submits category, trimmed subject, message, and idempotency key", async () => {
  const stub = mock.method(apiClient, "post", async (_url: string, body: unknown) => {
    assert.deepEqual(body, { category: "billing", subject: "Invoice question", body: "Please clarify this charge.", idempotencyKey: "00000000-0000-4000-8000-000000000001" });
    return { data: { success: true, data: { id: "00000000-0000-4000-8000-000000000002" } } } as never;
  });
  try {
    const result = await createCustomerSupportRequest({ category: "billing", subject: "Invoice question", body: "Please clarify this charge.", idempotencyKey: "00000000-0000-4000-8000-000000000001" });
    assert.equal(result.id, "00000000-0000-4000-8000-000000000002");
    assert.equal(stub.mock.callCount(), 1);
  } finally { stub.mock.restore(); }
});

test("support requests keep an optional associated website when supplied", async () => {
  const websiteId = "00000000-0000-4000-8000-000000000004";
  const stub = mock.method(apiClient, "post", async (_url: string, body: unknown) => {
    assert.deepEqual(body, { category: "website", subject: "Editor help", body: "Please help with this site.", idempotencyKey: "00000000-0000-4000-8000-000000000005", websiteId });
    return { data: { success: true, data: { id: "00000000-0000-4000-8000-000000000002" } } } as never;
  });
  try {
    await createCustomerSupportRequest({ category: "website", subject: "Editor help", body: "Please help with this site.", idempotencyKey: "00000000-0000-4000-8000-000000000005", websiteId });
    assert.equal(stub.mock.callCount(), 1);
  } finally { stub.mock.restore(); }
});

test("support reply sends validated text and the conversation-specific idempotency key", async () => {
  const stub = mock.method(apiClient, "post", async (url: string, body: unknown) => {
    assert.equal(url, "/customer/support/00000000-0000-4000-8000-000000000002/messages");
    assert.deepEqual(body, { body: "A follow-up", idempotencyKey: "00000000-0000-4000-8000-000000000003" });
    return { data: { success: true, data: { id: "00000000-0000-4000-8000-000000000002" } } } as never;
  });
  try {
    const result = await replyToCustomerSupport("00000000-0000-4000-8000-000000000002", " A follow-up ", "00000000-0000-4000-8000-000000000003");
    assert.equal(result.id, "00000000-0000-4000-8000-000000000002");
  } finally { stub.mock.restore(); }
});
