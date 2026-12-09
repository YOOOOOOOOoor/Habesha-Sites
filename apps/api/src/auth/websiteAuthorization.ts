export type WebsiteMembershipRole = "owner" | "editor" | "viewer";

/** Customer access policy for website routes; platform-admin bypass is handled explicitly by the router. */
export function canCustomerAccessWebsite(role: WebsiteMembershipRole, method: string, relativePath: string): boolean {
  if (relativePath === "orders" || relativePath.startsWith("orders/")) {
    if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return true;
    return (role === "owner" || role === "editor") && method.toUpperCase() === "PATCH";
  }
  if (relativePath === "analytics" || relativePath.startsWith("analytics/")) return role === "owner" && ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
  if (relativePath === "team" || relativePath.startsWith("team/")) return role === "owner";
  if (relativePath === "reviews" || relativePath.startsWith("reviews/")) return role === "owner";
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return true;
  if (relativePath === "publish" || relativePath === "settings") return role === "owner";
  if (relativePath === "status" || relativePath === "" || relativePath === "ownership") return false;
  if (relativePath === "content" || relativePath.startsWith("products")
    || relativePath.startsWith("product-categories") || relativePath === "media" || relativePath.startsWith("media/")) {
    return role === "owner" || role === "editor";
  }
  return false;
}
