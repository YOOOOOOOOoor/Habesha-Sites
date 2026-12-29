import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, ChartNoAxesCombined, CreditCard, Globe2, LayoutDashboard, LifeBuoy, LogOut, Menu, Settings, Users, X, Star } from "lucide-react";
import type { Ref } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { CustomerPortalContext } from "@/app/providers/CustomerPortalContext";
import { useCustomerAuth } from "@/app/providers/CustomerAuthProvider";
import { fetchCustomerDashboard, fetchCustomerEntitlements, fetchCustomerOnboarding } from "@/features/customer/customerApi";
import { fetchCustomerNotifications, fetchCustomerUnreadCount } from "@/features/customer/notificationApi";
import { apiClient } from "@/lib/apiClient";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CustomerSignOutDialog } from "@/components/CustomerSignOutDialog";
import { PortalHeaderFrame, PortalSidebarBrand, portalInitials } from "@/components/PortalHeaderFrame";
import { portalNavigationCountClassName, portalNavigationItemClassName, portalNavigationSectionHeadingClassName, portalSidebarClassName } from "@/components/PortalNavigation";
import { PortalSidebarToggle, PortalSidebarTooltips, usePortalSidebarCollapsed } from "@/components/PortalSidebar";
import { confirmCustomerSignOut } from "@/features/customer/customerSignOut";
import { CustomerFirstWebsitePrompt } from "@/components/CustomerPortalUI";

type NavigationItem = { label: string; to: string; icon: typeof LayoutDashboard; id: string };
const sections: { title: "Workspace" | "Communication" | "Account"; items: NavigationItem[] }[] = [
  { title: "Workspace", items: [
    { id: "overview", label: "Overview", to: "/customer/dashboard", icon: LayoutDashboard },
    { id: "websites", label: "Websites", to: "/customer/websites", icon: Globe2 },
    { id: "billing", label: "Plans & Billing", to: "/customer/subscription", icon: CreditCard },
    { id: "team", label: "Team & Invitations", to: "/customer/team", icon: Users },
    { id: "analytics", label: "Analytics", to: "/customer/analytics", icon: ChartNoAxesCombined },
    { id: "reviews", label: "Customer Reviews", to: "/customer/reviews", icon: Star },
  ] },
  { title: "Communication", items: [
    { id: "notifications", label: "Notifications", to: "/customer/notifications", icon: Bell },
    { id: "support", label: "Support", to: "/customer/support", icon: LifeBuoy },
  ] },
  { title: "Account", items: [
    { id: "account", label: "Account Settings", to: "/customer/account", icon: Settings },
  ] },
];

function navItemActive(id: string, pathname: string) {
  if (id === "overview") return pathname === "/customer/dashboard";
  if (id === "websites") return pathname === "/customer/websites" || /^\/customer\/websites\/[^/]+\/(editor|settings|orders)$/u.test(pathname);
  if (id === "billing") return pathname === "/customer/subscription";
  if (id === "team") return pathname === "/customer/team" || /^\/customer\/websites\/[^/]+\/team$/u.test(pathname);
  if (id === "analytics") return pathname === "/customer/analytics" || /^\/customer\/websites\/[^/]+\/analytics$/u.test(pathname);
  if (id === "reviews") return pathname === "/customer/reviews" || /^\/customer\/websites\/[^/]+\/reviews$/u.test(pathname);
  if (id === "support") return pathname.startsWith("/customer/support");
  if (id === "notifications") return pathname === "/customer/notifications";
  return id === "account" && (pathname === "/customer/account" || pathname === "/customer/settings");
}

const ONBOARDING_PATH = "/customer/onboarding";

/**
 * Until a self-registered customer creates their first website, every portal page sends them back to the
 * setup wizard, which reopens at the step they left with their answers. Support stays reachable (the wizard
 * opens it in a new tab). Accounts made by an administrator, and anyone with a website, are never redirected.
 */
export function firstWebsiteRedirect(pathname: string, search: string, setup: { needsFirstWebsite: boolean; selfService: boolean | undefined }): string | undefined {
  if (!setup.needsFirstWebsite || setup.selfService !== true) return undefined;
  if (pathname === ONBOARDING_PATH) return new URLSearchParams(search).get("create") === "1" ? ONBOARDING_PATH : undefined;
  if (pathname === "/customer/support" || pathname.startsWith("/customer/support/")) return undefined;
  return ONBOARDING_PATH;
}

/** The first-website wizard fills the whole screen, without the portal's sidebar, header or tab bar. */
export function isFocusedOnboarding(pathname: string, search: string, selfService: boolean | undefined): boolean {
  return pathname === ONBOARDING_PATH && new URLSearchParams(search).get("create") !== "1" && selfService !== false;
}

function customerPageTitle(pathname: string) {
  for (const section of sections) for (const item of section.items) if (navItemActive(item.id, pathname)) return item.label;
  if (pathname.startsWith("/customer/onboarding")) return "Website setup";
  return "Overview";
}

export function CustomerPortalHeader({ unreadCount = 0, title, leading }: { unreadCount?: number; title?: string; leading?: ReactNode; sidebarCollapsed?: boolean; onToggleSidebar?: () => void }) {
  return <PortalHeaderFrame brandHref="/" section="Workspace" sectionHref="/customer/dashboard" title={title} leading={leading} actions={<><ThemeToggle /><Link aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} className="relative inline-flex size-10 items-center justify-center rounded-lg border border-border bg-card text-secondary-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/notifications" title="Notifications">
      <Bell aria-hidden="true" size={18} />
      {unreadCount > 0 && <span aria-hidden="true" className="absolute right-2 top-2 size-2 rounded-full bg-brass-strong ring-2 ring-card"/>}
      {unreadCount > 0 && <span className="sr-only">{unreadCount}</span>}
    </Link></>} />;
}

export function CustomerPortalNavigation({ pathname, unreadCount = 0, onNavigate, collapsed = false, onSignOut, signOutError }: {
  pathname: string; unreadCount?: number; onNavigate?: () => void; collapsed?: boolean; onSignOut: () => void; signOutError?: string;
}) {
  return <nav aria-label="Customer navigation" className="portal-nav">
    {sections.map((section) => { const headingId = `customer-nav-${section.title.replaceAll(" ", "-").toLowerCase()}`; return <section aria-labelledby={headingId} key={section.title}>
      <h2 className={portalNavigationSectionHeadingClassName} id={headingId}>{section.title}</h2>
      <ul>{section.items.map(({ id, label, to, icon: Icon }) => {
        const active = navItemActive(id, pathname);
        const badge = id === "notifications" && unreadCount > 0 ? unreadCount > 99 ? "99+" : String(unreadCount) : undefined;
        return <li key={id}><Link aria-current={active ? "page" : undefined} aria-label={label} className={portalNavigationItemClassName(active, collapsed)} data-count={badge} data-tip={label} onClick={onNavigate} to={to}>
          <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
          <span className={collapsed ? "sr-only" : "portal-nav-label"}>{label}</span>
          {badge && <span aria-label={`${unreadCount} unread`} className={portalNavigationCountClassName}>{badge}</span>}
        </Link></li>;
      })}
      {section.title === "Account" && <li><button aria-label="Sign Out" className={portalNavigationItemClassName(false, collapsed)} data-tip="Sign out" onClick={onSignOut} type="button"><LogOut aria-hidden="true" size={18} strokeWidth={1.8} /><span className={collapsed ? "sr-only" : "portal-nav-label"}>Sign Out</span></button>{signOutError && <p className="px-2.5 pt-2 text-xs leading-5 text-danger" role="alert">{signOutError}</p>}</li>}
      </ul>
    </section>; })}
  </nav>;
}

const TAB_ITEMS = ["overview", "websites", "billing", "support"] as const;
const TAB_LABELS: Record<(typeof TAB_ITEMS)[number], string> = { overview: "Overview", websites: "Websites", billing: "Billing", support: "Support" };

/** Phones and small tablets: the main sections and "More" (the full navigation drawer) at the bottom. */
export function CustomerPortalTabBar({ pathname, unreadSupport = false, menuOpen, onOpenMenu, menuRef }: { pathname: string; unreadSupport?: boolean; menuOpen: boolean; onOpenMenu: () => void; menuRef?: Ref<HTMLButtonElement> }) {
  const items = sections.flatMap((section) => section.items).filter((item) => (TAB_ITEMS as readonly string[]).includes(item.id));
  const anyActive = items.some((item) => navItemActive(item.id, pathname));
  return <nav aria-label="Customer sections" className="portal-tabbar">
    {items.map(({ id, to, icon: Icon }) => {
      const active = navItemActive(id, pathname);
      return <Link aria-current={active ? "page" : undefined} className="portal-tabbar-item" key={id} to={to}>
        <Icon aria-hidden="true" size={22} strokeWidth={1.8} />
        {id === "support" && unreadSupport && <span className="portal-tabbar-dot"><span className="sr-only">New reply</span></span>}
        <span>{TAB_LABELS[id as (typeof TAB_ITEMS)[number]]}</span>
      </Link>;
    })}
    <button aria-controls="customer-navigation-drawer" data-active={anyActive ? undefined : "true"} aria-expanded={menuOpen} aria-haspopup="dialog" className="portal-tabbar-item" onClick={onOpenMenu} ref={menuRef} type="button">
      <Menu aria-hidden="true" size={22} strokeWidth={1.8} /><span>More</span>
    </button>
  </nav>;
}

export function CustomerPortalLayout() {
  const auth = useCustomerAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof fetchCustomerDashboard>>>();
  const [needsFirstWebsite, setNeedsFirstWebsite] = useState(false);
  /** Whether the customer registered themselves; undefined until their setup state has loaded. */
  const [selfService, setSelfService] = useState<boolean>();
  const [entitlements, setEntitlements] = useState<Awaited<ReturnType<typeof fetchCustomerEntitlements>>>();
  const [dashboardError, setDashboardError] = useState<string>();
  const [entitlementsError, setEntitlementsError] = useState<string>();
  const [notifications, setNotifications] = useState<Awaited<ReturnType<typeof fetchCustomerNotifications>>["notifications"]>([]);
  const [unreadCount, setUnreadCount] = useState<number>();
  const [notificationsError, setNotificationsError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileClosing, setMobileClosing] = useState(false);
  const [sidebarCollapsed, toggleSidebar] = usePortalSidebarCollapsed();
  const desktopSidebarRef = useRef<HTMLElement>(null);
  const [signOutError, setSignOutError] = useState<string>();
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const onboardingCache = useRef<{ customerId: string; customerGeneration: number; version: number; value: Awaited<ReturnType<typeof fetchCustomerOnboarding>> } | undefined>(undefined);
  const onboardingInFlight = useRef<{ customerId: string; customerGeneration: number; version: number; promise: Promise<Awaited<ReturnType<typeof fetchCustomerOnboarding>>> } | undefined>(undefined);
  const onboardingVersion = useRef(0);
  const customerGeneration = useRef(0);
  const customerId = auth.customer?.id;
  const currentCustomerId = useRef(customerId);
  currentCustomerId.current = customerId;
  const previousCustomerId = useRef(customerId);
  const drawerRef = useRef<HTMLDivElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const tabMenuRef = useRef<HTMLButtonElement>(null);
  const drawerOpener = useRef<HTMLElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const drawerCloseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wasMobileOpen = useRef(false);
  const drawerPath = useRef(location.pathname);
  const previousPath = useRef(location.pathname);
  const lastPortalRefresh = useRef(0);

  const refreshActivePortal = useCallback(() => {
    if (document.visibilityState !== "visible" || Date.now() - lastPortalRefresh.current < 5_000) return;
    lastPortalRefresh.current = Date.now();
    setLoadVersion((version) => version + 1);
  }, []);

  const requestOnboarding = useCallback(async (requestedCustomerId: string, force = false): Promise<Awaited<ReturnType<typeof fetchCustomerOnboarding>>> => {
    if (force) {
      onboardingVersion.current += 1;
      onboardingCache.current = undefined;
    }
    const inFlight = onboardingInFlight.current;
    if (!force && inFlight?.customerId === requestedCustomerId
      && inFlight.customerGeneration === customerGeneration.current
      && inFlight.version === onboardingVersion.current
      && currentCustomerId.current === requestedCustomerId) return inFlight.promise;
    if (inFlight) {
      await inFlight.promise.catch(() => undefined);
      if (currentCustomerId.current !== requestedCustomerId) throw new Error("Customer changed while loading onboarding.");
      return requestOnboarding(requestedCustomerId);
    }
    if (currentCustomerId.current !== requestedCustomerId) throw new Error("Customer changed while loading onboarding.");
    const requestCustomerGeneration = customerGeneration.current;
    const requestVersion = onboardingVersion.current;
    if (onboardingCache.current?.customerId === requestedCustomerId
      && onboardingCache.current.customerGeneration === requestCustomerGeneration
      && onboardingCache.current.version === requestVersion) return onboardingCache.current.value;
    let promise: Promise<Awaited<ReturnType<typeof fetchCustomerOnboarding>>>;
    promise = fetchCustomerOnboarding().then((value) => {
      if (currentCustomerId.current === requestedCustomerId
        && customerGeneration.current === requestCustomerGeneration
        && onboardingVersion.current === requestVersion) {
        onboardingCache.current = { customerId: requestedCustomerId, customerGeneration: requestCustomerGeneration, version: requestVersion, value };
      }
      return value;
    }).finally(() => {
      if (onboardingInFlight.current?.promise === promise) onboardingInFlight.current = undefined;
    });
    onboardingInFlight.current = { customerId: requestedCustomerId, customerGeneration: requestCustomerGeneration, version: requestVersion, promise };
    return promise;
  }, []);

  const getOnboarding = useCallback(() => {
    if (!customerId) return Promise.reject(new Error("Customer session is unavailable."));
    return requestOnboarding(customerId);
  }, [customerId, requestOnboarding]);

  const invalidateOnboarding = useCallback(() => {
    onboardingVersion.current += 1;
    onboardingCache.current = undefined;
  }, []);

  const refreshOnboarding = useCallback(async () => {
    if (!customerId) return;
    const requestedCustomerGeneration = customerGeneration.current;
    try {
      const onboarding = await requestOnboarding(customerId, true);
      if (currentCustomerId.current === customerId && customerGeneration.current === requestedCustomerGeneration) {
        setNeedsFirstWebsite(!onboarding.complete && !onboarding.hasWebsite);
        setSelfService(onboarding.selfService !== false);
      }
    } catch {
      // Keep existing state and let the next ordinary portal load retry; failed responses are not cached.
    }
  }, [customerId, requestOnboarding]);

  const refreshNotifications = useCallback(async () => {
    const results = await Promise.allSettled([fetchCustomerNotifications({ limit: 50, offset: 0 }), fetchCustomerUnreadCount()]);
    if (results[0].status === "fulfilled") { setNotifications(results[0].value.notifications); setNotificationsError(undefined); }
    else { setNotifications([]); setNotificationsError("Notifications could not be loaded."); }
    if (results[1].status === "fulfilled") setUnreadCount(results[1].value.unreadCount);
    else setUnreadCount(undefined);
  }, []);

  useEffect(() => {
    if (previousCustomerId.current === customerId) return;
    previousCustomerId.current = customerId;
    customerGeneration.current += 1;
    onboardingVersion.current += 1;
    onboardingCache.current = undefined;
    setDashboard(undefined);
    setEntitlements(undefined);
    setNeedsFirstWebsite(false);
    setSelfService(undefined);
    setDashboardError(undefined);
    setEntitlementsError(undefined);
    setLoading(true);
  }, [customerId]);

  useEffect(() => {
    let active = true;
    if (!dashboard && !entitlements) setLoading(true);
    const requestCustomerGeneration = customerGeneration.current;
    const onboardingRequest = customerId ? requestOnboarding(customerId) : Promise.reject(new Error("Customer session is unavailable."));
    // Setup state decides whether this customer belongs in the wizard, so apply it as soon as it arrives.
    void onboardingRequest.then((onboarding) => {
      if (!active || customerGeneration.current !== requestCustomerGeneration || currentCustomerId.current !== customerId) return;
      setNeedsFirstWebsite(!onboarding.complete && !onboarding.hasWebsite);
      setSelfService(onboarding.selfService !== false);
    }, () => undefined);
    void Promise.allSettled([fetchCustomerDashboard(), fetchCustomerEntitlements(), onboardingRequest]).then(async ([dashboardResult, entitlementResult, onboardingResult]) => {
      if (!active || customerGeneration.current !== requestCustomerGeneration || currentCustomerId.current !== customerId) return;
      if (dashboardResult.status === "fulfilled") { setDashboard(dashboardResult.value); setDashboardError(undefined); }
      else { setDashboard(undefined); setDashboardError("Your website overview could not be loaded."); }
      if (entitlementResult.status === "fulfilled") { setEntitlements(entitlementResult.value); setEntitlementsError(undefined); }
      else { setEntitlements(undefined); setEntitlementsError("Plan access could not be checked."); }
      const needsFirstWebsite = onboardingResult.status === "fulfilled"
        ? !onboardingResult.value.complete && !onboardingResult.value.hasWebsite
        : dashboardResult.status === "fulfilled" && !dashboardResult.value.onboardingComplete && dashboardResult.value.websites.length === 0;
      setNeedsFirstWebsite(needsFirstWebsite);
      await refreshNotifications();
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [customerId, loadVersion, refreshNotifications, requestOnboarding]);

  useEffect(() => {
    const onFocus = () => refreshActivePortal();
    const onVisibilityChange = () => refreshActivePortal();
    const interval = window.setInterval(refreshActivePortal, 60_000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [refreshActivePortal]);
  useEffect(() => {
    if (previousPath.current === location.pathname) return;
    previousPath.current = location.pathname;
    refreshActivePortal();
  }, [location.pathname, refreshActivePortal]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    if (mobileOpen) {
      wasMobileOpen.current = true;
      document.body.style.overflow = "hidden";
      drawerCloseRef.current?.focus();
    } else if (wasMobileOpen.current) {
      wasMobileOpen.current = false;
      const visible = (element: HTMLElement | null) => Boolean(element?.isConnected && element.getClientRects().length);
      const target = visible(drawerOpener.current) ? drawerOpener.current : visible(mobileTriggerRef.current) ? mobileTriggerRef.current : tabMenuRef.current;
      target?.focus();
    }
    return () => { if (mobileOpen) document.body.style.overflow = previousOverflow; };
  }, [mobileOpen]);
  useEffect(() => () => { if (drawerCloseTimer.current) clearTimeout(drawerCloseTimer.current); }, []);

  const redirectTo = firstWebsiteRedirect(location.pathname, location.search, { needsFirstWebsite, selfService });
  useEffect(() => {
    if (redirectTo && redirectTo !== `${location.pathname}${location.search}`) navigate(redirectTo, { replace: true });
  }, [location.pathname, location.search, navigate, redirectTo]);
  const focused = isFocusedOnboarding(location.pathname, location.search, selfService);

  const supportNew = notifications.some((notification) => notification.type === "support_admin_reply" && !notification.readAt);

  const signOut = async () => {
    setSignOutBusy(true);
    setSignOutError(undefined);
    try { await confirmCustomerSignOut({ logout: async () => { await apiClient.post("/customer/logout"); }, clearSession: auth.clearSession, navigate: () => navigate("/login", { replace: true }) }); setSignOutConfirmOpen(false); }
    catch { setSignOutError("Sign-out could not be confirmed. Please retry."); }
    finally { setSignOutBusy(false); }
  };

  const closeDrawer = useCallback(() => {
    if (mobileClosing) return;
    if (drawerCloseTimer.current) clearTimeout(drawerCloseTimer.current);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setMobileOpen(false); setMobileClosing(false); return; }
    setMobileClosing(true);
    drawerCloseTimer.current = setTimeout(() => { setMobileOpen(false); setMobileClosing(false); drawerCloseTimer.current = undefined; }, 260);
  }, [mobileClosing]);
  useEffect(() => {
    if (drawerPath.current === location.pathname) return;
    drawerPath.current = location.pathname;
    if (mobileOpen && !mobileClosing) closeDrawer();
  }, [location.pathname, mobileOpen, mobileClosing, closeDrawer]);
  const openDrawer = (event: { currentTarget: HTMLElement }) => {
    if (drawerCloseTimer.current) clearTimeout(drawerCloseTimer.current);
    drawerCloseTimer.current = undefined;
    setMobileClosing(false);
    drawerOpener.current = event.currentTarget;
    setMobileOpen(true);
  };
  const requestSignOut = useCallback(() => { setSignOutError(undefined); closeDrawer(); setSignOutConfirmOpen(true); }, [closeDrawer]);
  const portalState = useMemo(() => ({ customerId, dashboard, needsFirstWebsite, entitlements, notifications, unreadCount, unreadSupport: supportNew, loading, dashboardError, entitlementsError, notificationsError, retry: () => setLoadVersion((version) => version + 1), getOnboarding, invalidateOnboarding, refreshOnboarding, refreshNotifications, requestSignOut, firstWebsiteSetup: needsFirstWebsite && selfService === true }), [customerId, dashboard, needsFirstWebsite, entitlements, notifications, unreadCount, supportNew, loading, dashboardError, entitlementsError, notificationsError, getOnboarding, invalidateOnboarding, refreshOnboarding, refreshNotifications, requestSignOut, selfService]);
  const navigation = <CustomerPortalNavigation pathname={location.pathname} unreadCount={unreadCount} onNavigate={closeDrawer} onSignOut={requestSignOut} signOutError={signOutError} />;

  const signOutDialog = signOutConfirmOpen && <CustomerSignOutDialog busy={signOutBusy} error={signOutError} onCancel={() => { if (!signOutBusy) setSignOutConfirmOpen(false); }} onConfirm={() => void signOut()} />;
  if (focused) return <CustomerPortalContext.Provider value={portalState}>
    <div className="customer-portal customer-portal--focused min-h-screen w-full min-w-0 overflow-x-clip bg-background text-foreground"><Outlet/>{signOutDialog}</div>
  </CustomerPortalContext.Provider>;

  return <CustomerPortalContext.Provider value={portalState}>
    <div className="customer-portal min-h-screen w-full min-w-0 overflow-x-clip bg-background text-foreground">
      <div className="portal-frame" data-collapsed={sidebarCollapsed} inert={mobileOpen}>
        <aside aria-label="Customer sidebar" className={portalSidebarClassName(sidebarCollapsed)} id="customer-sidebar" ref={desktopSidebarRef}>
          <PortalSidebarBrand href="/" caption="Customer workspace"/>
          <PortalSidebarToggle aria-label={sidebarCollapsed ? "Expand customer navigation" : "Collapse customer navigation"} collapsed={sidebarCollapsed} controls="customer-sidebar" onToggle={toggleSidebar}/>
          <div className="portal-sidebar-scroll"><CustomerPortalNavigation pathname={location.pathname} unreadCount={unreadCount} collapsed={sidebarCollapsed} onSignOut={requestSignOut} signOutError={signOutError}/></div>
          <div className="portal-sidebar-foot"><Link className="portal-user hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" data-tip="Account settings" to="/customer/account"><span aria-hidden="true" className="portal-avatar">{portalInitials(auth.customer?.displayName || auth.customer?.email)}</span><span className="grid min-w-0"><span className="truncate text-[13px] font-semibold text-foreground">{(auth.customer?.displayName || auth.customer?.email) ?? "Your account"}</span><span className="text-xs text-muted-foreground">Account settings</span></span></Link></div>
          <PortalSidebarTooltips collapsed={sidebarCollapsed} containerRef={desktopSidebarRef}/>
        </aside>
        <div className="portal-content">
          <CustomerPortalHeader unreadCount={unreadCount} title={customerPageTitle(location.pathname)} leading={<button aria-controls="customer-navigation-drawer" aria-expanded={mobileOpen} aria-haspopup="dialog" aria-label="Open customer navigation" className="hidden size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={openDrawer} ref={mobileTriggerRef} type="button"><Menu aria-hidden="true" size={18} /></button>} />
          <main className="customer-portal-main portal-main min-h-[calc(100dvh-4rem)] min-w-0 px-4 py-5 sm:px-6 sm:py-6 xl:px-8" style={{ ["--portal-max" as string]: "1440px" }}>{needsFirstWebsite && /^\/customer\/websites\/[^/]+\/(settings|analytics|reviews|team)$/u.test(location.pathname) ? <CustomerFirstWebsitePrompt loadError={dashboardError} onRetry={() => setLoadVersion((version) => version + 1)}/> : <Outlet />}</main>
          <CustomerPortalTabBar menuOpen={mobileOpen} menuRef={tabMenuRef} onOpenMenu={() => openDrawer({ currentTarget: tabMenuRef.current! })} pathname={location.pathname} unreadSupport={supportNew} />
        </div>
      </div>
      {mobileOpen && <div className="customer-mobile-drawer fixed inset-0 z-50 lg:hidden" data-state={mobileClosing ? "closing" : "open"}><button aria-hidden="true" className="customer-mobile-drawer-backdrop absolute inset-0 bg-black/45" onClick={closeDrawer} tabIndex={-1} type="button"/><div aria-label="Customer navigation menu" aria-modal="true" className="customer-mobile-drawer-panel absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] min-w-0 flex-col overflow-x-hidden border-r border-border bg-sidebar text-foreground shadow-overlay" data-state={mobileClosing ? "closing" : "open"} id="customer-navigation-drawer" onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); closeDrawer(); return; }
        if (event.key !== "Tab") return;
        const focusable = [...(drawerRef.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? [])];
        const first = focusable[0]; const last = focusable.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === drawerRef.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }} ref={drawerRef} role="dialog" tabIndex={-1}>
        <div className="relative shrink-0"><PortalSidebarBrand href="/" caption="Customer workspace"/><button aria-label="Close customer navigation" className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-lg text-secondary-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={closeDrawer} ref={drawerCloseRef} tabIndex={mobileClosing ? -1 : 0} type="button"><X size={18}/></button></div>
        <div className="portal-sidebar-scroll">{navigation}</div>
      </div></div>}
      {signOutDialog}
    </div>
  </CustomerPortalContext.Provider>;
}
