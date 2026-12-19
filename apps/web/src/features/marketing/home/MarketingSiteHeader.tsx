import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Coffee, Menu, X } from "lucide-react";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { useAuth } from "@/app/providers/AuthProvider";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import { Icon, sectionHref, TemplatesSectionLink } from "./homeUi";
import { TEMPLATES_SECTION_HASHES } from "@/features/marketing/marketingNavigation";

type SectionVisibility = ResolvedHomepageContent["sections"]["visibility"];
/** The design's header order. Hidden sections drop out of the navigation. */
const NAV_LINKS = [
  { hash: "#templates", label: "Templates", section: "templates" },
  { hash: "#how-it-works", label: "How it works", section: "steps" },
  { hash: "#features", label: "Features", section: "features" },
  { hash: "#pricing", label: "Pricing", section: "pricing" },
  { hash: "#faq", label: "FAQ", section: "faq" },
] as const;

export type MarketingAccountStatus = "loading" | "authenticated" | "unauthenticated";
/** The Home page editor's preview shows the page as a signed-out visitor sees it, whoever is signed in. */
export const MarketingAccountStatusOverride = createContext<MarketingAccountStatus | undefined>(undefined);
export function useMarketingAccountStatus() {
  const customerAuth = useCustomerAuth();
  const adminAuth = useAuth();
  const override = useContext(MarketingAccountStatusOverride);
  if (override) return { status: override, dashboardTo: "/customer/dashboard" } as const;
  const status: MarketingAccountStatus = adminAuth.status === "authenticated" || customerAuth.status === "authenticated"
    ? "authenticated"
    : adminAuth.status === "unauthenticated" && customerAuth.status === "unauthenticated" ? "unauthenticated" : "loading";
  return { status, dashboardTo: adminAuth.status === "authenticated" ? "/admin" : "/customer/dashboard" } as const;
}

/** Public pages check both sessions on arrival and when the window regains focus (a sign-in in another tab). */
function useMarketingSessionCheck() {
  const { refresh: refreshCustomer } = useCustomerAuth();
  const { refresh: refreshAdmin } = useAuth();
  useEffect(() => {
    const refreshBoth = () => { void refreshCustomer(); void refreshAdmin(); };
    refreshBoth();
    window.addEventListener("focus", refreshBoth);
    return () => window.removeEventListener("focus", refreshBoth);
  }, [refreshCustomer, refreshAdmin]);
}

/**
 * The public site header. On the homepage it sits on the hero and turns solid once the hero copy scrolls
 * away; elsewhere it is solid and its section links lead back to the homepage.
 */
export function MarketingSiteHeader({ onHomepage, visibility, solid = !onHomepage }: { onHomepage: boolean; visibility?: SectionVisibility; solid?: boolean }) {
  const { status, dashboardTo } = useMarketingAccountStatus();
  useMarketingSessionCheck();
  const [scrolled, setScrolled] = useState(solid);
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (solid) { setScrolled(true); return; }
    const heroCopy = document.querySelector("[data-home-hero-copy]");
    if (!heroCopy || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry!.isIntersecting), { rootMargin: "-72px 0px 0px 0px", threshold: 0 });
    observer.observe(heroCopy);
    return () => observer.disconnect();
  }, [solid]);

  const links = NAV_LINKS.filter((link) => !visibility || visibility[link.section]);
  const close = () => setMenuOpen(false);
  const account = status === "authenticated"
    ? <Link className="lp-btn lp-btn-ink" to={dashboardTo}>Dashboard</Link>
    : <>
      <Link className="lp-btn lp-btn-ghost lp-hide-sm" to="/login">Sign in</Link>
      <Link className="lp-btn lp-btn-ink" to="/register">Create your website</Link>
    </>;

  return <header className={`lp-site-head${scrolled ? " lp-scrolled" : ""}`} ref={headerRef}>
    <div className="lp-wrap">
      <a className="lp-logo" href={onHomepage ? "#top" : "/"}><span className="lp-logo-mark"><Icon className="lp-i-18" icon={Coffee} /></span>Ethio Sites</a>
      <nav aria-label="Main navigation" className="lp-site-nav">
        {links.map((link) => TEMPLATES_SECTION_HASHES.includes(link.hash) ? <TemplatesSectionLink key={link.hash}>{link.label}</TemplatesSectionLink> : <a href={sectionHref(link.hash, onHomepage)} key={link.hash}>{link.label}</a>)}
      </nav>
      <span className="lp-grow" />
      {/* Kept invisible (not absent) while the session is checked, so the header does not shift. */}
      <span className="lp-account" data-pending={status === "loading" ? "true" : undefined}>{status !== "loading" && account}</span>
      <Drawer modal onOpenChange={setMenuOpen} open={menuOpen} swipeDirection="right">
        <DrawerTrigger render={<button aria-label="Open menu" className="lp-menu-btn" type="button"><Icon icon={Menu} /></button>} />
        <DrawerContent className="lp-sheet">
          <DrawerHeader>
            <div><DrawerTitle><span aria-hidden="true" className="lp-logo-mark"><Icon className="lp-i-18" icon={Coffee} /></span>Ethio Sites</DrawerTitle><DrawerDescription className="lp-sr-only">Site navigation</DrawerDescription></div>
            <DrawerClose render={<button aria-label="Close menu" className="lp-drawer-close" type="button"><X aria-hidden="true" size={19} /></button>} />
          </DrawerHeader>
          <nav aria-label="Site navigation" className="lp-drawer-nav">
            {links.map((link) => TEMPLATES_SECTION_HASHES.includes(link.hash) ? <TemplatesSectionLink key={link.hash} onClick={close}>{link.label}</TemplatesSectionLink> : <a href={sectionHref(link.hash, onHomepage)} key={link.hash} onClick={close}>{link.label}</a>)}
          </nav>
          {status !== "loading" && <div className="lp-drawer-account">
            {status === "authenticated"
              ? <Link className="lp-drawer-primary" onClick={close} to={dashboardTo}>Dashboard</Link>
              : <><Link className="lp-drawer-primary" onClick={close} to="/register">Create your website</Link><Link className="lp-drawer-secondary" onClick={close} to="/login">Sign in</Link><p className="lp-drawer-note">Free Essential plan · No coding needed</p></>}
          </div>}
        </DrawerContent>
      </Drawer>
    </div>
  </header>;
}
