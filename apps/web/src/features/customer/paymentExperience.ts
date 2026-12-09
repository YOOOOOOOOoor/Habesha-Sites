import type { CustomerSubscriptionSummary, PaymentMethod, PaymentRequest, PlanChangeRequest } from "@habesha/contracts";
import { PaymentTransactionReferenceSchema } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";

export const MAX_PAYMENT_RECEIPT_BYTES = 5 * 1024 * 1024;

export function customerBillingPeriodLabel(period: string): string {
  if (period === "annual" || period === "yearly") return "Yearly";
  if (period === "monthly") return "Monthly";
  if (period === "manual") return "Manual";
  return period;
}

export function renewalPendingMessage(period: string, subscription?: Pick<NonNullable<CustomerSubscriptionSummary["subscription"]>, "status" | "expiresAt"> | null, currentExpiry?: string): string {
  const selectedPeriod = customerBillingPeriodLabel(period).toLowerCase();
  if (subscription?.status === "expired") return `Your current subscription and seven-day grace period have ended. If an administrator approves this ${selectedPeriod} renewal, the new period starts at approval time. This payment is manual; no automatic charge will be made.`;
  if (currentExpiry) return `Your ${selectedPeriod} renewal is awaiting administrator review. Your current period still ends ${currentExpiry}; pending payment does not extend it or pause grace. If approved before the seven-day grace period ends, the new period starts from that expiry; if approved after grace, it starts at approval time. Payment is manual, with no automatic charge.`;
  return `Your ${selectedPeriod} renewal is awaiting administrator review. Pending payment does not activate or extend your subscription; the current expiry and grace rules continue. Payment is manual, with no automatic charge.`;
}

export function renewalApprovedMessage(period: string, hasLinkedPeriod: boolean): string {
  const selectedPeriod = customerBillingPeriodLabel(period).toLowerCase();
  return hasLinkedPeriod
    ? `An administrator approved your ${selectedPeriod} renewal. The linked subscription period above shows the confirmed start and end dates.`
    : `An administrator approved your ${selectedPeriod} renewal. Its confirmed subscription period dates are not available in this payment history.`;
}

export function validatePaymentReceiptFile(file: Pick<File, "type" | "size">): string | undefined {
  if (file.type !== "image/jpeg" && file.type !== "image/png") return "Choose a JPEG or PNG receipt image.";
  if (file.size < 1 || file.size > MAX_PAYMENT_RECEIPT_BYTES) return "Receipt images must be no larger than 5 MiB.";
  return undefined;
}

export function validatePaymentReference(reference: string): string | undefined {
  const result = PaymentTransactionReferenceSchema.safeParse(reference);
  return result.success ? undefined : "Enter a transaction reference using 4–120 letters, numbers, dots, dashes, slashes or underscores.";
}

export async function replaceUploadedPaymentReceipt(currentReceiptId: string, upload: () => Promise<string>, removePrevious: (receiptId: string) => Promise<void>) {
  const replacementReceiptId = await upload();
  if (!currentReceiptId || currentReceiptId === replacementReceiptId) return { receiptId: replacementReceiptId, previousCleanupPending: false };
  try {
    await removePrevious(currentReceiptId);
    return { receiptId: replacementReceiptId, previousCleanupPending: false };
  } catch {
    return { receiptId: replacementReceiptId, previousCleanupPending: true };
  }
}

export function paymentMethodLabel(method: PaymentMethod): string {
  return method === "cbe" ? "Commercial Bank of Ethiopia (CBE)" : "Telebirr";
}

export function paymentStatusLabel(status: PaymentRequest["status"]): string {
  if (status === "pending") return "Pending verification";
  if (status === "approved") return "Approved";
  return "Rejected";
}

export interface DashboardPaymentNotice {
  key: string;
  tone: "amber" | "terracotta" | "rose" | "blue";
  title: string;
  message: string;
  dismissible?: boolean;
}

const planNames = { legacy_free: "Unpaid draft", free: "Essential", basic: "Professional", premium: "Business Plus", test_plan: "Test Plan" } as const;

export function buildDashboardPaymentNotices(requests: PlanChangeRequest[], payments: PaymentRequest[]): DashboardPaymentNotice[] {
  const notices: DashboardPaymentNotice[] = [];
  for (const request of requests) {
    if (request.status === "awaiting_payment" && !payments.some((payment) => payment.planChangeRequestId === request.id && payment.status === "pending")) {
      notices.push({ key: `plan:${request.id}`, tone: "amber", title: "Payment needed", message: `Your request for the ${planNames[request.requestedPlanKey]} plan is ready. Review payment instructions and submit your receipt.` });
    }
  }
  for (const request of payments) {
    if (request.status === "pending") notices.push({ key: `payment:${request.id}`, tone: "blue", title: "Payment under review", message: `Your ${planNames[request.planKey]} plan payment is pending administrator verification.` });
    if (request.status === "rejected") notices.push({ key: `payment:${request.id}`, tone: "rose", title: "Payment needs attention", message: request.rejectionReason || "Your payment was rejected. Review the details and contact support if you need help." });
    if (request.status === "approved") notices.push({ key: `payment:${request.id}`, tone: "terracotta", title: "Payment approved", message: `Your ${planNames[request.planKey]} plan payment was approved.`, dismissible: true });
  }
  return notices;
}

export function safePaymentError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 401) return "Your customer session has expired. Sign in again to continue.";
  if (error.status === 413 || error.code === "REQUEST_TOO_LARGE" || error.code === "RECEIPT_SIZE_UNSUPPORTED") return "The receipt is larger than the 5 MiB limit.";
  if (error.status === 415 || error.code === "RECEIPT_TYPE_UNSUPPORTED" || error.code === "UNSUPPORTED_IMAGE") return "Choose a JPEG or PNG receipt image.";
  if (error.code === "PAYMENT_REQUEST_CONFLICT") return "A payment has already been submitted for this request, or this transaction reference was used before. Refresh payment history.";
  if (error.code === "PLAN_CHANGE_NOT_READY_FOR_PAYMENT") return "This plan request is not ready for payment. Refresh the page to check its status.";
  if (error.status !== undefined && error.status >= 500) return "Payment services are temporarily unavailable. Your current plan has not changed; try again later.";
  return error.message;
}

export async function runPaymentSubmissionOnce(lock: { current: boolean }, submit: () => Promise<void>): Promise<boolean> {
  if (lock.current) return false;
  lock.current = true;
  try { await submit(); return true; }
  finally { lock.current = false; }
}


export function safePlanOperationError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 401) return "Your customer session has expired. Sign in again to continue.";
  if (error.status !== undefined && error.status >= 500) {
    return `${fallback}${error.requestId ? ` (Request ID: ${error.requestId})` : ""}`;
  }
  return error.message;
}
