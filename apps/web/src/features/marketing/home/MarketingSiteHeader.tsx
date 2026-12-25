import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { useAuth } from "@/app/providers/AuthProvider";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import { BrandPetals } from "@/components/PortalHeaderFrame";
import { GlowToggle } from "@/components/GlowToggle";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useSlidingMarker } from "./useSlidingMarker";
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
 * The public site header: a rounded bar that narrows and turns to glass once the page scrolls. On the
 * homepage a pill marks the section on screen; elsewhere the links lead back to the homepage.
 */
export function MarketingSiteHeader({ onHomepage, visibility, solid = !onHomepage }: { onHomepage: boolean; visibility?: SectionVisibility; solid?: boolean }) {
  const { status, dashboardTo } = useMarketingAccountStatus();
  useMarketingSessionCheck();
  const [scrolled, setScrolled] = useState(solid);
  const [menuOpen, setMenuOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const navRef = useRef<HTMLElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  useSlidingMarker(navRef, markerRef, current);

  useEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = 0;
      setScrolled(solid || window.scrollY > 48);
      if (!onHomepage) return;
      const line = Math.min(window.innerHeight * 0.38, 330);
      setCurrent(NAV_LINKS.filter((link) => (document.querySelector(link.hash)?.getBoundingClientRect().top ?? Infinity) <= line).at(-1)?.hash ?? "");
    };
    const queue = () => { if (!frame) frame = window.requestAnimationFrame(follow); };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue, { passive: true });
    return () => { window.removeEventListener("scroll", queue); window.removeEventListener("resize", queue); if (frame) window.cancelAnimationFrame(frame); };
  }, [onHomepage, solid]);

  const links = NAV_LINKS.filter((link) => !visibility || visibility[link.section]);
  const close = () => setMenuOpen(false);
  const account = status === "authenticated"
    ? <Link className="lp-btn lp-btn-ink" to={dashboardTo}>Dashboard<Icon icon={ArrowUpRight} /></Link>
    : <>
      <Link className="lp-btn lp-btn-ghost lp-hide-sm" to="/login">Sign in</Link>
      <Link className="lp-btn lp-btn-ink" to="/register">Create your website<Icon icon={ArrowUpRight} /></Link>
    </>;

  return <header className={`lp-site-head${scrolled ? " lp-scrolled" : ""}`}>
    <div className="lp-head-bar">
      <a className="lp-logo" href={onHomepage ? "#top" : "/"}><BrandPetals className="lp-petals" />Ethio Sites</a>
      <nav aria-label="Main navigation" className="lp-site-nav" ref={navRef}>
        <span aria-hidden="true" className="lp-marker" ref={markerRef} />
        {links.map((link) => TEMPLATES_SECTION_HASHES.includes(link.hash) ? <TemplatesSectionLink current={current === link.hash} key={link.hash}>{link.label}</TemplatesSectionLink> : <a aria-current={current === link.hash ? "location" : undefined} href={sectionHref(link.hash, onHomepage)} key={link.hash}>{link.label}</a>)}
      </nav>
      <GlowToggle className="lp-theme" />
      <ThemeToggle className="lp-theme" />
      {/* Kept invisible (not absent) while the session is checked, so the header does not shift. */}
      <span className="lp-account" data-pending={status === "loading" ? "true" : undefined}>{status !== "loading" && account}</span>
      <Drawer modal onOpenChange={setMenuOpen} open={menuOpen} swipeDirection="right">
        <DrawerTrigger render={<button aria-label="Open menu" className="lp-menu-btn" type="button"><Icon icon={Menu} /></button>} />
        <DrawerContent className="lp-sheet">
          <DrawerHeader>
            <div><DrawerTitle><BrandPetals className="lp-petals" />Ethio Sites</DrawerTitle><DrawerDescription className="lp-sr-only">Site navigation</DrawerDescription></div>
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
