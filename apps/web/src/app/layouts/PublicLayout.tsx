import { Outlet, useLocation } from "react-router";
import { ThemeToggle } from "@/components/ThemeToggle";

export function PublicLayout() {
  const { pathname } = useLocation();
  const isCustomerWebsite = pathname.startsWith("/site/");
  const isPublicMarketingPage = pathname === "/" || pathname === "/templates" || pathname.startsWith("/templates/");
  return (
    <main className="min-h-screen bg-background text-foreground">
      {!isPublicMarketingPage && !isCustomerWebsite && <div className="fixed bottom-5 right-5 z-50"><ThemeToggle /></div>}
      <Outlet />
    </main>
  );
}
