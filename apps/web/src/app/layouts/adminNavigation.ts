export type AdminDestination = "overview" | "analytics" | "templates" | "websites" | "create" | "homepage" | "subscriptions" | "customers" | "payments" | "accounts" | "publishing" | "activity" | "support" | "emailDeliveries";

export function isWebsiteEditorRoute(pathname: string): boolean {
  return /^\/admin\/websites\/[^/]+\/editor\/?$/u.test(pathname);
}

export function getAdminDestination(pathname: string): AdminDestination {
  if (pathname === "/admin") return "overview";
  if (pathname === "/admin/analytics") return "analytics";
  if (pathname === "/admin/templates" || pathname.startsWith("/admin/template-defaults/")) return "templates";
  if (pathname === "/admin/websites/new") return "create";
  if (pathname === "/admin/plans") return "subscriptions";
  if (pathname.startsWith("/admin/homepage")) return "homepage";
  if (pathname === "/admin/subscriptions") return "subscriptions";
  if (pathname === "/admin/customers" || pathname.startsWith("/admin/customers/")) return "customers";
  if (pathname === "/admin/payments") return "payments";
  if (pathname === "/admin/payment-accounts") return "accounts";
  if (pathname === "/admin/publishing-approval") return "publishing";
  if (pathname === "/admin/activity") return "activity";
  if (pathname === "/admin/email-deliveries" || pathname.startsWith("/admin/email-deliveries/")) return "emailDeliveries";
  if (pathname.startsWith("/admin/support")) return "support";
  return "websites";
}
