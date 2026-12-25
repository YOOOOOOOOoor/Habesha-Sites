import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { test } from "node:test";
import type { PaymentRequest, PlanChangeRequest } from "@habesha/contracts";
import { ApiError, apiClient } from "@/lib/apiClient";
import { CustomerPaymentConfirmation, CustomerPaymentSubmission, PaymentQuoteSummary } from "@/features/customer/CustomerPaymentSubmission";
import { CustomerPaymentNotices } from "@/features/customer/CustomerPaymentNotices";
import { deleteCustomerPaymentReceipt, fetchCustomerPaymentReceipt, submitCustomerPayment, uploadCustomerPaymentReceipt } from "@/features/customer/subscriptionApi";
import { buildDashboardPaymentNotices, customerBillingPeriodLabel, MAX_PAYMENT_RECEIPT_BYTES, paymentMethodLabel, paymentStatusLabel, renewalApprovedMessage, renewalPendingMessage, replaceUploadedPaymentReceipt, runPaymentSubmissionOnce, safePaymentError, safePlanOperationError, validatePaymentReceiptFile, validatePaymentReference } from "@/features/customer/paymentExperience";
import { PaymentHistory, PlanChangeRequestHistory } from "@/routes/CustomerSubscriptionPage";

const planRequest: PlanChangeRequest = {
  id: "00000000-0000-4000-8000-000000000001", currentPlanKey: "free", requestedPlanKey: "basic", requestType: "plan_change", status: "awaiting_payment",
  message: null, createdAt: "2026-11-01T10:00:00.000Z", decidedAt: "2026-11-02T10:00:00.000Z", decisionReason: null,
  cancelledAt: null, closedAt: null, closeReason: null,
};

function payment(status: PaymentRequest["status"], override: Partial<PaymentRequest> = {}): PaymentRequest {
  return {
    id: "00000000-0000-4000-8000-000000000010", planChangeRequestId: planRequest.id, planKey: "basic",
    priceId: "00000000-0000-4000-8000-000000000011", billingPeriod: "quarterly", amount: 450, currency: "ETB",
    method: "cbe", transactionReference: "REF-12345", receiptId: "00000000-0000-4000-8000-000000000012",
    status, submittedAt: "2026-11-03T10:00:00.000Z", reviewedBy: status === "pending" ? null : "00000000-0000-4000-8000-000000000013",
    reviewedAt: status === "pending" ? null : "2026-11-04T10:00:00.000Z",
    rejectionReason: status === "rejected" ? "The amount could not be matched." : null,
    ...override,
  };
}

const activePrice = { id: "00000000-0000-4000-8000-000000000021", planKey: "basic" as const, currency: "ETB", billingPeriod: "monthly", amount: 450 };
const cbe = { method: "cbe" as const, accountHolder: "Configured holder", accountNumber: "Configured CBE account", phoneNumber: null, instructions: "Use the approved invoice reference.", isActive: true, updatedAt: "2026-11-01T00:00:00.000Z" };
const telebirr = { method: "telebirr" as const, accountHolder: "Configured wallet holder", accountNumber: null, phoneNumber: "+251900000000", instructions: "Send using the configured wallet.", isActive: true, updatedAt: "2026-11-01T00:00:00.000Z" };

test("customer without payment requests has an empty dashboard notice list", () => {
  assert.deepEqual(buildDashboardPaymentNotices([], []), []);
  assert.match(renderToStaticMarkup(createElement(PaymentHistory, { payments: [] })), /You have no payment requests/u);
});

test("paid plan-change requests are payment-ready without an administrator plan decision", () => {
  const html = renderToStaticMarkup(createElement(PlanChangeRequestHistory, { requests: [planRequest], onCancel: () => {} }));
  assert.match(html, /Payment needed/u);
  assert.match(html, /Your plan and access change only after an administrator verifies the payment and approves this request/u);
  assert.doesNotMatch(html, /administrator review/u);
  assert.match(html, /Cancel request/u);
});

test("plan-change request history renders empty and admin-rejected states with the supplied reason", () => {
  assert.match(renderToStaticMarkup(createElement(PlanChangeRequestHistory, { requests: [], onCancel: () => {} })), /No plan-change requests/u);
  const rejected = renderToStaticMarkup(createElement(PlanChangeRequestHistory, { requests: [{ ...planRequest, status: "rejected", decisionReason: "Please choose a different plan." }], onCancel: () => {} }));
  assert.match(rejected, /Rejected/u);
  assert.match(rejected, /Please choose a different plan\./u);
});

test("approved and cancelled plan-change badges use neutral theme tokens", () => {
  const html = renderToStaticMarkup(createElement(PlanChangeRequestHistory, { requests: [
    { ...planRequest, currentPlanKey: "basic", requestedPlanKey: "premium", status: "approved" },
    { ...planRequest, currentPlanKey: "basic", requestedPlanKey: "premium", status: "cancelled" },
  ], onCancel: () => {} }));
  assert.match(html, /Professional <span aria-label="to">→<\/span> Business Plus/u);
  const approved = html.match(/<li[^>]*>[\s\S]*?Approved[\s\S]*?<\/li>/u)?.[0] ?? "";
  const cancelled = html.match(/<li[^>]*>[\s\S]*?Cancelled[\s\S]*?<\/li>/u)?.[0] ?? "";
  for (const badge of [approved, cancelled]) {
    assert.ok(badge.includes("border-transparent bg-muted"));
    assert.ok(badge.includes("text-secondary-foreground"));
    assert.doesNotMatch(badge, /bg-emerald|text-emerald/u);
  }
  assert.match(html, /Approved/u);
  assert.match(html, /Cancelled/u);
  assert.doesNotMatch(html, /#176b4e|#2c8a5c/u);
});

test("approved paid plan request shows payment needed until a payment is submitted", () => {
  const notices = buildDashboardPaymentNotices([planRequest], []);
  assert.equal(notices.length, 1);
  assert.equal(notices[0]?.title, "Payment needed");
  assert.match(notices[0]?.message ?? "", /Professional plan/u);
  assert.deepEqual(buildDashboardPaymentNotices([planRequest], [payment("pending")]).map((notice) => notice.title), ["Payment under review"]);
});

test("CBE payment instructions and the configured amount and billing period render from API values", () => {
  const html = renderToStaticMarkup(createElement(CustomerPaymentSubmission, { request: planRequest, prices: [activePrice], methods: [cbe], onSubmitted: async () => {} }));
  assert.match(html, /Configured CBE account/u);
  assert.match(html, /Use the approved invoice reference\./u);
  assert.match(html, /ETB.*450\.00.*per month/u);
  assert.match(html, /image\/jpeg,image\/png/u);
  assert.match(html, /5 MiB/u);
});

test("Telebirr instructions use only configured account details", () => {
  const html = renderToStaticMarkup(createElement(CustomerPaymentSubmission, { request: planRequest, prices: [activePrice], methods: [telebirr], onSubmitted: async () => {} }));
  assert.match(html, /Telebirr/u);
  assert.match(html, /\+251900000000/u);
  assert.match(html, /Send using the configured wallet\./u);
  assert.doesNotMatch(html, /Configured CBE account/u);
});

test("missing payment methods or prices show explicit empty states", () => {
  const noMethods = renderToStaticMarkup(createElement(CustomerPaymentSubmission, { request: planRequest, prices: [activePrice], methods: [], onSubmitted: async () => {} }));
  const noPrices = renderToStaticMarkup(createElement(CustomerPaymentSubmission, { request: planRequest, prices: [], methods: [cbe], onSubmitted: async () => {} }));
  assert.match(noMethods, /Payment instructions are not currently available/u);
  assert.match(noPrices, /price and billing period are not configured/u);
});

test("transaction reference and receipt validation match backend size and MIME rules", () => {
  assert.equal(validatePaymentReference("  REF-12345  "), undefined);
  assert.match(validatePaymentReference("!" ) ?? "", /transaction reference/u);
  assert.match(validatePaymentReceiptFile({ type: "application/pdf", size: 100 }) ?? "", /JPEG or PNG/u);
  assert.match(validatePaymentReceiptFile({ type: "image/png", size: MAX_PAYMENT_RECEIPT_BYTES + 1 }) ?? "", /5 MiB/u);
  assert.equal(validatePaymentReceiptFile({ type: "image/jpeg", size: MAX_PAYMENT_RECEIPT_BYTES }), undefined);
  assert.equal(paymentMethodLabel("cbe"), "Commercial Bank of Ethiopia (CBE)");
});

test("receipt replacement uploads first and removes the old unsubmitted receipt afterward", async () => {
  const operations: string[] = [];
  const replacement = await replaceUploadedPaymentReceipt("old-receipt", async () => { operations.push("upload"); return "new-receipt"; }, async (id) => { operations.push(`remove:${id}`); });
  assert.deepEqual(operations, ["upload", "remove:old-receipt"]);
  assert.deepEqual(replacement, { receiptId: "new-receipt", previousCleanupPending: false });
});

test("failed receipt replacement preserves the existing receipt and never attempts to delete it", async () => {
  const operations: string[] = [];
  await assert.rejects(replaceUploadedPaymentReceipt("valid-receipt", async () => { operations.push("upload"); throw new Error("upload failed"); }, async (id) => { operations.push(`remove:${id}`); } ), /upload failed/u);
  assert.deepEqual(operations, ["upload"]);
});

test("receipt replacement retains the new upload when old receipt cleanup fails", async () => {
  const result = await replaceUploadedPaymentReceipt("old-receipt", async () => "new-receipt", async () => { throw new Error("cleanup unavailable"); });
  assert.deepEqual(result, { receiptId: "new-receipt", previousCleanupPending: true });
});

test("renewal messaging distinguishes monthly and yearly periods and preserves lifecycle timing", () => {
  const activeSubscription = { status: "active", expiresAt: "2026-12-01T00:00:00.000Z" } as const;
  const graceSubscription = { ...activeSubscription, status: "grace" } as const;
  const expiredSubscription = { ...activeSubscription, status: "expired" } as const;
  assert.equal(customerBillingPeriodLabel("monthly"), "Monthly"); assert.equal(customerBillingPeriodLabel("annual"), "Yearly");
  const monthly = renewalPendingMessage("monthly", activeSubscription, "Dec 1, 2026");
  assert.match(monthly, /monthly renewal is awaiting administrator review/u); assert.match(monthly, /current period still ends Dec 1, 2026/u); assert.match(monthly, /does not extend it or pause grace/u); assert.match(monthly, /before the seven-day grace period ends/u); assert.match(monthly, /after grace, it starts at approval time/u); assert.match(monthly, /no automatic charge/u);
  const yearly = renewalPendingMessage("annual", graceSubscription, "Dec 1, 2026");
  assert.match(yearly, /yearly renewal is awaiting administrator review/u); assert.match(yearly, /starts from that expiry/u);
  const afterGrace = renewalPendingMessage("monthly", expiredSubscription);
  assert.match(afterGrace, /seven-day grace period have ended/u); assert.match(afterGrace, /new period starts at approval time/u); assert.match(afterGrace, /manual; no automatic charge/u);
  assert.match(renewalApprovedMessage("annual", true), /approved your yearly renewal/u);
  assert.match(renewalApprovedMessage("monthly", true), /confirmed start and end dates/u);
});

test("duplicate payment submission clicks are locked while the first request is in flight", async () => {
  const lock = { current: false };
  let complete!: () => void;
  let calls = 0;
  const first = runPaymentSubmissionOnce(lock, async () => { calls += 1; await new Promise<void>((resolve) => { complete = resolve; }); });
  assert.equal(await runPaymentSubmissionOnce(lock, async () => { calls += 1; }), false);
  assert.equal(calls, 1);
  complete();
  assert.equal(await first, true);
  assert.equal(lock.current, false);
});

test("payment history distinguishes pending, approved and rejected states and displays rejection reasons", () => {
  assert.equal(paymentStatusLabel("pending"), "Pending verification");
  assert.equal(paymentStatusLabel("approved"), "Approved");
  assert.equal(paymentStatusLabel("rejected"), "Rejected");
  const html = renderToStaticMarkup(createElement(PaymentHistory, { payments: [payment("pending"), payment("approved", { id: "00000000-0000-4000-8000-000000000020" }), payment("rejected", { id: "00000000-0000-4000-8000-000000000030" })] }));
  assert.match(html, /Pending verification/u);
  assert.match(html, /Approved/u);
  assert.match(html, /Rejected/u);
  assert.match(html, /The amount could not be matched\./u);
  assert.equal((html.match(/View receipt/gu) ?? []).length, 3);
});

test("rejected payment recovery keeps the rejection visible and offers a new current-price request", () => {
  const rejectedRequest: PlanChangeRequest = { ...planRequest, status: "rejected", requestType: "renewal", decisionReason: "Renewal receipt was unreadable." };
  const rejectedPayment = payment("rejected", { planChangeRequestId: rejectedRequest.id, rejectionReason: "Reference does not match the transfer." });
  let recovered: PlanChangeRequest | undefined;
  const html = renderToStaticMarkup(createElement(PaymentHistory, { payments: [rejectedPayment], requests: [rejectedRequest], onRecover: (request) => { recovered = request; } }));
  assert.match(html, /Reference does not match the transfer/u); assert.match(html, /Correct the issue above/u); assert.match(html, /saved quote remain in your history/u); assert.match(html, /current plan availability, pricing and promotions/u); assert.match(html, /Start a new payment request/u);
  assert.equal(recovered, undefined, "rendering recovery does not submit a request; the explicit customer action invokes the callback");
});

test("saved quote displays the immutable base, promotion, discount, period and final amount", () => {
  const saved = payment("pending", { amount: 85, billingPeriod: "monthly", pricingSnapshot: { priceVersionId: activePrice.id, originalAmount: 100, discountAmount: 15, finalAmount: 85, promotion: { id: "00000000-0000-4000-8000-000000000031", name: "Launch offer", percentage: 15, startsAt: "2026-11-01T00:00:00.000Z", endsAt: "2026-12-01T00:00:00.000Z" } } });
  const html = renderToStaticMarkup(createElement(PaymentQuoteSummary, { payment: saved }));
  assert.match(html, /Base price/u); assert.match(html, /100\.00/u); assert.match(html, /Launch offer \(15% off\)/u); assert.match(html, /-ETB\s?15\.00/u); assert.match(html, /Final payable amount/u); assert.match(html, /85\.00/u); assert.match(html, /Monthly billing/u);
});

test("saved quote without a promotion omits fake discount and promotion rows", () => {
  const saved = payment("pending", { amount: 450, pricingSnapshot: { priceVersionId: activePrice.id, originalAmount: 450, discountAmount: 0, finalAmount: 450, promotion: null } });
  const html = renderToStaticMarkup(createElement(PaymentQuoteSummary, { payment: saved }));
  assert.match(html, /Base price/u); assert.match(html, /Final payable amount/u); assert.doesNotMatch(html, /Discount|promotion|off/u);
});

test("legacy payment without a complete saved quote falls back to its historical amount", () => {
  const html = renderToStaticMarkup(createElement(PaymentQuoteSummary, { payment: payment("approved", { amount: 425, pricingSnapshot: null }) }));
  assert.match(html, /Payment amount/u); assert.match(html, /425\.00/u); assert.match(html, /detailed saved price breakdown is not available/u); assert.doesNotMatch(html, /Base price|Discount|promotion/u);
});

test("successful submission confirmation shows pending review details and makes clear it does not activate the plan", () => {
  const submitted = payment("pending", { amount: 85, transactionReference: "REF-SAVED-123", billingPeriod: "monthly", pricingSnapshot: { priceVersionId: activePrice.id, originalAmount: 100, discountAmount: 15, finalAmount: 85, promotion: { id: "00000000-0000-4000-8000-000000000031", name: "Launch offer", percentage: 15, startsAt: "2026-11-01T00:00:00.000Z", endsAt: "2026-12-01T00:00:00.000Z" } } });
  const html = renderToStaticMarkup(createElement(CustomerPaymentConfirmation, { payment: submitted }));
  assert.match(html, /Your request is awaiting review/u); assert.match(html, /Pending Review/u); assert.match(html, /ETB\s?85\.00/u); assert.match(html, /Professional/u); assert.match(html, /Monthly billing/u); assert.match(html, /Commercial Bank of Ethiopia/u); assert.match(html, /REF-SAVED-123/u); assert.match(html, /administrator must review and approve/u); assert.match(html, /does not activate your subscription/u);
});

test("renewal confirmation names its selected monthly period and leaves expiry unchanged while pending", () => {
  const submitted = payment("pending", { billingPeriod: "monthly" });
  const subscription = { status: "active", billingModel: "monthly", billingPeriod: "monthly", renewalBillingPeriod: "monthly", startedAt: "2026-02-01T00:00:00.000Z", expiresAt: "2026-03-01T00:00:00.000Z", cancellationScheduled: false, cancellationEffectiveAt: null, scheduledDowngradePlanKey: null, scheduledDowngradeAt: null } as const;
  const html = renderToStaticMarkup(createElement(CustomerPaymentConfirmation, { payment: submitted, requestType: "renewal", subscription }));
  assert.match(html, /Monthly billing/u); assert.match(html, /monthly renewal is awaiting administrator review/u); assert.match(html, /current period still ends/u); assert.match(html, /pending payment does not extend it/u); assert.match(html, /no automatic charge/u); assert.match(html, /does not activate your subscription/u);
});

test("dashboard notifications cover awaiting payment, verification, approval and rejection", () => {
  const notices = buildDashboardPaymentNotices([planRequest], [
    payment("pending"), payment("approved", { id: "00000000-0000-4000-8000-000000000020", planChangeRequestId: "00000000-0000-4000-8000-000000000022" }),
    payment("rejected", { id: "00000000-0000-4000-8000-000000000030", planChangeRequestId: "00000000-0000-4000-8000-000000000032" }),
  ]);
  assert.deepEqual(notices.map((notice) => notice.title), ["Payment under review", "Payment approved", "Payment needs attention"]);
  assert.equal(notices[1]?.tone, "terracotta");
  assert.match(notices[2]?.message ?? "", /could not be matched/u);
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/customer/dashboard" }, createElement(CustomerPaymentNotices, { notices })));
  assert.match(html, /Payment under review/u);
  assert.match(html, /Payment approved/u);
  assert.match(html, /Payment needs attention/u);
  assert.equal((html.match(/href="\/customer\/subscription"/gu) ?? []).length, 3);
});

test("payment API functions upload, submit the exact contract and fetch a protected receipt blob", async (context) => {
  const originalAdapter = apiClient.defaults.adapter;
  const calls: Array<{ url?: string; method?: string; data?: unknown; headers: Record<string, unknown>; responseType?: string }> = [];
  apiClient.defaults.adapter = async (config) => {
    calls.push({ url: config.url, method: config.method, data: config.data, headers: config.headers.toJSON(), responseType: config.responseType });
    let data: unknown;
    if (config.url?.endsWith("/payments/receipts")) data = { success: true, data: { receiptId: "00000000-0000-4000-8000-000000000012", mediaType: "image/png", sizeBytes: 64 } };
    else if (config.url === "/customer/payments") data = { success: true, data: payment("pending", { pricingSnapshot: { priceVersionId: activePrice.id, originalAmount: 450, discountAmount: 0, finalAmount: 450, promotion: null } }) };
    else data = new Blob(["receipt"], { type: "image/png" });
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
  context.after(() => { apiClient.defaults.adapter = originalAdapter; });
  const file = new File([new Uint8Array([1, 2, 3])], "receipt.png", { type: "image/png" });
  const receipt = await uploadCustomerPaymentReceipt(file);
  assert.equal(receipt.receiptId, "00000000-0000-4000-8000-000000000012");
  assert.equal(calls[0]?.url, "/customer/payments/receipts");
  assert.equal(calls[0]?.headers["Content-Type"], "image/png");
  assert.equal(calls[0]?.data instanceof File, true);

  const created = await submitCustomerPayment({ planChangeRequestId: planRequest.id, priceId: activePrice.id, method: "cbe", transactionReference: " REF-12345 ", receiptId: receipt.receiptId });
  assert.equal(created.status, "pending");
  assert.deepEqual(created.pricingSnapshot, { priceVersionId: activePrice.id, originalAmount: 450, discountAmount: 0, finalAmount: 450, promotion: null });
  const submitted = typeof calls[1]?.data === "string" ? JSON.parse(calls[1].data) as unknown : calls[1]?.data;
  assert.deepEqual(submitted, { planChangeRequestId: planRequest.id, priceId: activePrice.id, method: "cbe", transactionReference: "REF-12345", receiptId: receipt.receiptId });

  const protectedReceipt = await fetchCustomerPaymentReceipt(receipt.receiptId);
  assert.equal(protectedReceipt instanceof Blob, true);
  assert.equal(calls[2]?.url, `/customer/payments/receipts/${receipt.receiptId}`);
  assert.equal(calls[2]?.responseType, "blob");
  await deleteCustomerPaymentReceipt(receipt.receiptId);
  assert.equal(calls[3]?.method, "delete");
  assert.equal(calls[3]?.url, `/customer/payments/receipts/${receipt.receiptId}`);
});

test("payment API upload failures and expired sessions return safe customer messages", async (context) => {
  const originalAdapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = async () => { throw new Error("PostgreSQL SQL detail must not be shown"); };
  context.after(() => { apiClient.defaults.adapter = originalAdapter; });
  const file = new File([new Uint8Array([1])], "receipt.png", { type: "image/png" });
  await assert.rejects(uploadCustomerPaymentReceipt(file), (error: unknown) => {
    const message = safePaymentError(error, "Upload failed.");
    assert.match(message, /reach the server/u);
    assert.doesNotMatch(message, /PostgreSQL/u);
    return true;
  });
  assert.match(safePaymentError(new ApiError("Request could not be completed.", { status: 401 }), "Fallback"), /session has expired/u);
});


test("plan-change server errors use plan-specific wording and preserve request IDs", () => {
  const message = safePlanOperationError(new ApiError("An unexpected error occurred.", { status: 500, code: "INTERNAL_ERROR", requestId: "request-123" }), "We couldn't submit your plan-change request right now. Your current plan is unchanged. Refresh your request history before trying again.");
  assert.equal(message, "We couldn't submit your plan-change request right now. Your current plan is unchanged. Refresh your request history before trying again. (Request ID: request-123)");
  assert.doesNotMatch(message, /Payment services/u);
});
