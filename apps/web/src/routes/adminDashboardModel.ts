import type { WebsitePublication } from "@habesha/contracts";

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
