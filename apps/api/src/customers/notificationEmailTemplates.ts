import type { CustomerNotification } from "@habesha/contracts";

export type BillingEmailNotification = Pick<CustomerNotification, "type" | "title" | "message" | "targetPath">;

const subjects: Partial<Record<CustomerNotification["type"], string>> = {
  payment_submitted: "Payment submitted for review",
  payment_approved: "Payment confirmed",
  payment_rejected: "Payment needs attention",
  subscription_activated: "Your subscription is active",
  subscription_renewed: "Your subscription has been renewed",
  subscription_expired: "Your subscription period has ended",
  subscription_grace_started: "Your subscription is in its grace period",
  subscription_cancellation_scheduled: "Subscription cancellation scheduled",
  subscription_reactivated: "Subscription renewal reactivated",
  subscription_downgrade_scheduled: "Plan downgrade scheduled",
  subscription_downgrade_cancelled: "Scheduled downgrade cancelled",
  subscription_downgrade_applied: "Your scheduled plan change is active",
  business_plus_activated: "Business Plus is active",
  business_plus_reactivated: "Business Plus is active again",
  business_plus_deactivated: "Business Plus was deactivated",
  trial_granted: "Your trial has started",
  trial_expired: "Your trial has ended",
  subscription_billing_period_changed: "Your next billing period has changed",
  subscription_expiring_7_days: "Your subscription expires in 7 days",
  subscription_expiring_1_day: "Your subscription expires tomorrow",
};

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/gu, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]!);
}

function customerLink(origin: string, targetPath: string | null): string {
  const parsedOrigin = new URL(origin);
  const candidate = targetPath?.startsWith("/customer/") ? new URL(targetPath, parsedOrigin.origin) : null;
  const safeUrl = candidate && candidate.origin === parsedOrigin.origin && candidate.pathname.startsWith("/customer/")
    ? candidate
    : new URL("/customer/dashboard", parsedOrigin.origin);
  return safeUrl.toString();
}

export function renderBillingNotificationEmail(input: {
  notification: BillingEmailNotification;
  customerName: string;
  appOrigin: string;
}): { subject: string; text: string; html: string } {
  const { notification } = input;
  const subject = subjects[notification.type] ?? "An update to your Habesha Sites account";
  const customerName = input.customerName.replace(/\s+/gu, " ").trim().slice(0, 100) || "there";
  const url = customerLink(input.appOrigin, notification.targetPath);
  const text = `Hello ${customerName},\n\n${notification.title}\n\n${notification.message}\n\nView your account: ${url}\n\nHabesha Sites`;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>${escapeEmailHtml(subject)}</title></head><body style="margin:0;background:#f4f6f5;font-family:Arial,sans-serif;color:#18231f"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6f5;padding:24px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dce4e0;border-radius:12px"><tr><td style="padding:24px 24px 12px"><p style="margin:0;color:#176b4e;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">Habesha Sites</p><h1 style="margin:18px 0 8px;font-size:22px;line-height:1.3">${escapeEmailHtml(notification.title)}</h1><p style="margin:0 0 16px;color:#52635b;font-size:15px;line-height:1.65">Hello ${escapeEmailHtml(customerName)},</p><p style="margin:0;color:#33443c;font-size:15px;line-height:1.65">${escapeEmailHtml(notification.message)}</p><p style="margin:24px 0"><a href="${escapeEmailHtml(url)}" style="display:inline-block;background:#176b4e;color:#ffffff;text-decoration:none;font-weight:700;border-radius:8px;padding:12px 18px">View your account</a></p><p style="margin:0;color:#697870;font-size:12px;line-height:1.6">This is an essential account and billing update from Habesha Sites.</p></td></tr></table><p style="max-width:560px;margin:14px auto 0;color:#697870;font-size:12px;line-height:1.5">Habesha Sites · Customer account notification</p></td></tr></table></body></html>`;
  return { subject, text, html };
}
