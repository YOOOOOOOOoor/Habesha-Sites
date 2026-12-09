import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { apiClient } from "@/lib/apiClient";
import { assignAdminSupportConversation, fetchAdminSupport, fetchAdminSupportAssignees, fetchAdminSupportConversation, fetchAdminSupportUnreadCount, sendAdminSupportReply, updateAdminSupportStatus } from "@/features/admin/adminSupportApi";

const conversationId = "00000000-0000-4000-8000-000000000011";
const customerId = "00000000-0000-4000-8000-000000000012";
const adminId = "00000000-0000-4000-8000-000000000013";
const time = "2026-10-01T12:00:00.000Z";
const conversation = { id: conversationId, category: "billing", subject: "Invoice question", status: "open", websiteId: null, websiteSlug: null, customerId, customerName: "Customer One", customerEmail: "one@example.test", priority: true, assignedAdminId: null, assignedAdminName: null, createdAt: time, updatedAt: time, lastMessageAt: time, messages: [{ id: "00000000-0000-4000-8000-000000000014", senderType: "customer", body: "Please help.", createdAt: time }] };

test("admin support list sends filters and parses the paginated priority-ordered response", async () => {
  const stub = mock.method(apiClient, "get", async (url: string, config?: { params?: unknown }) => {
    assert.equal(url, "/admin/support");
    assert.deepEqual(config?.params, { status: "open", category: "billing", priority: true, customerId, search: "one@example.test", limit: 25, offset: 0 });
    return { data: { success: true, data: { conversations: [conversation], hasNext: false, limit: 25, offset: 0, statusCounts: { open: 8, in_progress: 3, waiting_for_customer: 1, resolved: 2 } } } } as never;
  });
  try {
    const result = await fetchAdminSupport({ status: "open", category: "billing", priority: true, customerId, search: "one@example.test", limit: 25, offset: 0 });
    assert.equal(result.conversations[0]?.priority, true);
    assert.equal(result.offset, 0);
    assert.deepEqual(result.statusCounts, { open: 8, in_progress: 3, waiting_for_customer: 1, resolved: 2 });
  } finally { stub.mock.restore(); }
});

test("admin support unread badge reads the authoritative count endpoint", async () => {
  const stub = mock.method(apiClient, "get", async (url: string) => { assert.equal(url, "/admin/support/unread-count"); return { data: { success: true, data: { count: 2 } } } as never; });
  try { assert.equal(await fetchAdminSupportUnreadCount(), 2); } finally { stub.mock.restore(); }
});

test("admin support detail validates the complete customer/admin message history", async () => {
  const stub = mock.method(apiClient, "get", async (url: string) => {
    assert.equal(url, `/admin/support/${conversationId}`);
    return { data: { success: true, data: conversation } } as never;
  });
  try { assert.equal((await fetchAdminSupportConversation(conversationId)).messages?.[0]?.body, "Please help."); }
  finally { stub.mock.restore(); }
});

test("admin support assignment, status, and reply use existing endpoints", async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const fakeWindow = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });
  let queueUpdates = 0;
  fakeWindow.addEventListener("admin-work-queue-updated", () => { queueUpdates += 1; });
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const postStub = mock.method(apiClient, "post", async (url: string, body: unknown) => { calls.push({ method: "post", url, body }); return { data: { success: true, data: { id: conversationId } } } as never; });
  const patchStub = mock.method(apiClient, "patch", async (url: string, body: unknown) => { calls.push({ method: "patch", url, body }); return { data: { success: true, data: url.endsWith("/status") ? { id: conversationId, status: "resolved" } : { id: conversationId, adminId } } } as never; });
  try {
    await sendAdminSupportReply(conversationId, "  We can help.  ", "00000000-0000-4000-8000-000000000015");
    await updateAdminSupportStatus(conversationId, "resolved");
    await assignAdminSupportConversation(conversationId, adminId);
    assert.equal(queueUpdates, 2, "reply and status changes refresh actionable support counts; assignment does not");
    assert.deepEqual(calls, [
      { method: "post", url: `/admin/support/${conversationId}/messages`, body: { body: "We can help.", idempotencyKey: "00000000-0000-4000-8000-000000000015" } },
      { method: "patch", url: `/admin/support/${conversationId}/status`, body: { status: "resolved" } },
      { method: "patch", url: `/admin/support/${conversationId}/assignment`, body: { adminId } },
    ]);
  } finally {
    postStub.mock.restore(); patchStub.mock.restore();
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("admin support assignee list validates active administrator choices", async () => {
  const stub = mock.method(apiClient, "get", async (url: string) => { assert.equal(url, "/admin/support/assignees"); return { data: { success: true, data: { admins: [{ id: adminId, name: "Admin One" }] } } } as never; });
  try { assert.deepEqual(await fetchAdminSupportAssignees(), [{ id: adminId, name: "Admin One" }]); }
  finally { stub.mock.restore(); }
});
