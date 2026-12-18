import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ChevronDown, Coffee, Menu, X } from "lucide-react";
import { Link } from "react-router";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { useAuth } from "@/app/providers/AuthProvider";
import { CustomerAccountNavigation } from "@/routes/CustomerAccountNavigation";
import { fetchHomepageContent } from "@/features/marketing/homepageApi";
import { DEFAULT_HOMEPAGE_CONTENT, type HomepageSectionSettings } from "@habesha/contracts";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import "@/styles/publicMarketingNavigation.css";

/** Order follows the prototype header: How it works, Features, Pricing, FAQ. */
const homepageSections = [
  ["how-it-works", "How it works", "steps"],
  ["features", "Features", "features"],
  ["pricing", "Pricing", "pricing"],
  ["faq", "FAQ", "faq"],
] as const;

function HomepageSectionMenu({ mobile = false, inline = false, onNavigate, sections }: { mobile?: boolean; inline?: boolean; onNavigate?: () => void; sections: HomepageSectionSettings }) {
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeFromOutside = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (!menu?.open || menu.getClientRects().length === 0 || !(event.target instanceof Node) || menu.contains(event.target)) return;
      const focusWasInside = menu.contains(document.activeElement);
      menu.open = false;
      if (focusWasInside) menu.querySelector("summary")?.focus({ preventScroll: true });
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      const menu = menuRef.current;
      if (event.key !== "Escape" || !menu?.open || menu.getClientRects().length === 0) return;
      event.preventDefault();
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", closeFromOutside);
    document.addEventListener("keydown", closeFromEscape);
    return () => {
      document.removeEventListener("pointerdown", closeFromOutside);
      document.removeEventListener("keydown", closeFromEscape);
    };
  }, []);

  const selectSection = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const menu = menuRef.current;
    if (menu) menu.open = false;
    const sectionId = new URL(event.currentTarget.href, window.location.href).hash.slice(1);
    event.preventDefault();
    const section = document.getElementById(sectionId);
    if (section) {
      section.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      window.requestAnimationFrame(() => section.focus({ preventScroll: true }));
    }
    onNavigate?.();
  };

  const visibleSections = homepageSections.filter(([, , sectionId]) => sections.visibility[sectionId]);
  if (visibleSections.length === 0) return null;
  const links = <>{visibleSections.map(([id, label]) => <a className={inline ? "public-marketing-header__section-link" : undefined} href={`/#${id}`} key={id} onClick={selectSection}>{label}</a>)}</>;

  if (inline) return <>{links}</>;
  if (mobile) return <div aria-label="Homepage sections" className="public-mobile-drawer__sections" role="group">{links}</div>;
  return <details className="public-marketing-header__sections" ref={menuRef}>
    <summary>On this page <ChevronDown aria-hidden="true" size={14} /></summary>
    <div className="public-marketing-header__sections-menu">{links}</div>
  </details>;
}

export function PublicMarketingNavigation({ currentPage }: { currentPage: "home" | "templates" }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const homeLinkRef = useRef<HTMLAnchorElement>(null);
  const templatesLinkRef = useRef<HTMLAnchorElement>(null);
  const [activeHighlight, setActiveHighlight] = useState({ left: 0, width: 0 });
  const [homepageSectionsSettings, setHomepageSectionsSettings] = useState<HomepageSectionSettings>(DEFAULT_HOMEPAGE_CONTENT.sections);
  const [homepageContentReady, setHomepageContentReady] = useState(false);
  const customerAuth = useCustomerAuth();
  const adminAuth = useAuth();
  const dashboardTo = adminAuth.status === "authenticated" ? "/admin" : "/customer/dashboard";
  const navigationStatus = adminAuth.status === "authenticated" || customerAuth.status === "authenticated"
    ? "authenticated"
    : adminAuth.status === "unauthenticated" && customerAuth.status === "unauthenticated" ? "unauthenticated" : "loading";
  const closeMenu = () => setMobileMenuOpen(false);

  useEffect(() => {
    if (currentPage !== "home") {
      setHomepageContentReady(false);
      return;
    }
    const controller = new AbortController();
    void fetchHomepageContent(controller.signal)
      .then((content) => setHomepageSectionsSettings(content.sections))
      .catch(() => { if (!controller.signal.aborted) setHomepageSectionsSettings(DEFAULT_HOMEPAGE_CONTENT.sections); })
      .finally(() => { if (!controller.signal.aborted) setHomepageContentReady(true); });
    return () => controller.abort();
  }, [currentPage]);

  useLayoutEffect(() => {
    setMobileMenuOpen(false);
  }, [currentPage]);

  useEffect(() => {
    void customerAuth.refresh();
    void adminAuth.refresh();
    const refreshOnFocus = () => { void customerAuth.refresh(); };
    const refreshAdminOnFocus = () => { void adminAuth.refresh(); };
    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("focus", refreshAdminOnFocus);
    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("focus", refreshAdminOnFocus);
    };
  }, [customerAuth.refresh, adminAuth.refresh]);

  useLayoutEffect(() => {
    const updateHighlight = () => {
      const nav = navRef.current;
      const activeLink = currentPage === "home" ? homeLinkRef.current : templatesLinkRef.current;
      if (!nav || !activeLink) return;
      const navBounds = nav.getBoundingClientRect();
      const linkBounds = activeLink.getBoundingClientRect();
      const left = linkBounds.left - navBounds.left - 8;
      const width = linkBounds.width + 16;
      setActiveHighlight((previous) => previous.left === left && previous.width === width
        ? previous
        : { left, width });
    };

    updateHighlight();
    window.addEventListener("resize", updateHighlight);
    const resizeObserver = "ResizeObserver" in window ? new ResizeObserver(updateHighlight) : undefined;
    if (resizeObserver && navRef.current) resizeObserver.observe(navRef.current);
    if (resizeObserver && homeLinkRef.current) resizeObserver.observe(homeLinkRef.current);
    if (resizeObserver && templatesLinkRef.current) resizeObserver.observe(templatesLinkRef.current);
    return () => {
      window.removeEventListener("resize", updateHighlight);
      resizeObserver?.disconnect();
    };
  }, [currentPage]);

  return <header className="public-marketing-header">
    <div className="public-marketing-header__inner">
      <Link aria-label="Ethio Sites home" aria-current={currentPage === "home" ? "page" : undefined} className="public-marketing-header__brand" onClick={closeMenu} to="/">
        <span className="public-marketing-header__brand-icon"><Coffee aria-hidden="true" size={19} /></span>
        <span className="public-marketing-header__brand-name">Ethio Sites</span>
      </Link>
      <nav aria-label="Main navigation" className="public-marketing-header__nav" ref={navRef}>
        {currentPage === "templates" && <>
          <span aria-hidden="true" className="public-marketing-header__active-highlight" style={{ left: activeHighlight.left, width: activeHighlight.width }} />
          <Link className="public-marketing-header__page-link" onClick={closeMenu} ref={homeLinkRef} to="/">Home</Link>
          <Link aria-current="page" className="public-marketing-header__page-link" onClick={closeMenu} ref={templatesLinkRef} to="/templates">Templates</Link>
        </>}
        {currentPage === "home" && <>
          <Link className="public-marketing-header__page-link" onClick={closeMenu} to="/templates">Templates</Link>
          {homepageContentReady && <HomepageSectionMenu inline sections={homepageSectionsSettings} />}
        </>}
      </nav>
      <div className="public-marketing-header__actions">
        <div className="public-marketing-header__account"><CustomerAccountNavigation dashboardTo={dashboardTo} status={navigationStatus} /></div>
      </div>
      <Drawer modal open={mobileMenuOpen} onOpenChange={setMobileMenuOpen} swipeDirection="right">
        <DrawerTrigger render={<button aria-label="Open navigation menu" className="public-marketing-header__toggle" type="button"><Menu aria-hidden="true" size={20} /></button>} />
        <DrawerContent>
          <DrawerHeader>
            <div><DrawerTitle>Ethio Sites</DrawerTitle><DrawerDescription>{currentPage === "home" ? "Homepage navigation" : "Templates navigation"}</DrawerDescription></div>
            <DrawerClose render={<button aria-label="Close navigation menu" className="public-mobile-drawer__close" type="button"><X aria-hidden="true" size={19} /></button>} />
          </DrawerHeader>
          <nav aria-label={currentPage === "home" ? "Homepage navigation" : "Templates navigation"} className="public-mobile-drawer__nav" id="public-mobile-navigation">
            <DrawerClose render={<Link aria-current={currentPage === "home" ? "page" : undefined} onClick={closeMenu} to="/">Home</Link>} />
            <DrawerClose render={<Link aria-current={currentPage === "templates" ? "page" : undefined} onClick={closeMenu} to="/templates">Templates</Link>} />
            {currentPage === "home" && homepageContentReady && <HomepageSectionMenu mobile onNavigate={closeMenu} sections={homepageSectionsSettings} />}
          </nav>
          {navigationStatus !== "loading" && <div className="public-marketing-header__mobile-account"><CustomerAccountNavigation dashboardTo={dashboardTo} mobile onNavigate={closeMenu} status={navigationStatus} /></div>}
        </DrawerContent>
      </Drawer>
    </div>
  </header>;
}
