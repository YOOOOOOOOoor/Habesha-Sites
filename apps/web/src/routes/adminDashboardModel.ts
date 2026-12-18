import type { WebsitePublication } from "@habesha/contracts";
import { Activity, BadgeCheck, BadgeDollarSign, CreditCard, Globe2, Hourglass, Inbox, Mail, UserPlus, Users, type LucideIcon } from "lucide-react";

export function getPublicationLabel(publication: WebsitePublication | undefined): string {
  if (!publication) return "Publication status unavailable";
  if (!publication.publishedVersionId) return "Not published";
  return publication.hasUnpublishedChanges ? "Published · draft has changes" : "Published · up to date";
}

export function getAdminActivityDestination(resource: string, resourceId: string): string | undefined {
  const id=encodeURIComponent(resourceId);
  if(resource==="customer")return `/admin/customers/${id}`;
  if(resource==="website")return `/admin/websites/${id}/settings`;
  if(resource==="payment")return `/admin/payments?paymentId=${id}`;
  if(resource==="plan_change")return "/admin/subscriptions?tab=requests";
  if(resource==="plan_price")return "/admin/subscriptions?tab=pricing";
  if(resource==="payment_account")return "/admin/payment-accounts";
  if(resource==="publication_approval")return "/admin/publishing-approval";
  return undefined;
}

export function getAdminActivityResourceLabel(resource: string): string {
  return ({ customer: "customer", website: "website", payment: "payment", plan_change: "plan request", plan_price: "plan pricing", payment_account: "payment account", publication_approval: "publication approval" } as Record<string,string>)[resource] ?? "platform";
}

/** Readable label for an activity code, for example "payment.approved" -> "Payment approved". */
export function getAdminActivityLabel(action: string): string {
  const label = action.replace(/[._]+/gu, " ").replace(/\s+/gu, " ").trim();
  return label ? label[0]!.toUpperCase() + label.slice(1) : "Platform activity";
}

/** Icon for an activity row, chosen from the action family and resource. */
export function getAdminActivityIcon(action: string, resource: string): LucideIcon {
  const family = action.split(".")[0] ?? "";
  if (family === "support") return Inbox;
  if (family === "team" || action.includes("invitation")) return UserPlus;
  if (family === "payment" || resource === "payment") return BadgeDollarSign;
  if (family === "subscription" || family === "plan" || family === "trial" || family === "override" || resource === "plan_change" || resource === "plan_price") return family === "trial" ? Hourglass : CreditCard;
  if (family === "notification_email") return Mail;
  if (resource === "publication_approval") return BadgeCheck;
  if (family === "website" || resource === "website") return Globe2;
  if (family === "customer" || resource === "customer") return Users;
  return Activity;
}
