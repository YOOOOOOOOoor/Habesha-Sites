import { Outlet, useLocation } from "react-router";
import { ThemeToggle } from "@/components/ThemeToggle";

export function PublicLayout() {
  const { pathname } = useLocation();
  const isCustomerWebsite = pathname.startsWith("/site/");
  const isPublicMarketingPage = pathname === "/" || pathname.startsWith("/templates/");
  // Portal pages carry a theme toggle in their own header, and customer sign-in
  // pages (/login, /register and the administrator sign-in) are always light, so the floating toggle is only for the remaining pages.
  const isSignInPage = pathname === "/login" || pathname === "/register" || pathname === "/gentesyor/login";
  const hasOwnThemeControl = isSignInPage || pathname.startsWith("/customer") || pathname.startsWith("/admin");
  // The homepage has its own header, main landmark and footer, so its wrapper is not a second <main>.
  const Root = pathname === "/" ? "div" : "main";
  return (
    <Root className={`min-h-screen bg-background text-foreground${isCustomerWebsite ? " published-site-scope" : ""}`}>
      {!isPublicMarketingPage && !isCustomerWebsite && !hasOwnThemeControl && <div className="fixed bottom-5 right-5 z-50"><ThemeToggle /></div>}
      <Outlet />
    </Root>
  );
}
