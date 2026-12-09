import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, ChartNoAxesCombined, ChevronLeft, ChevronRight, CreditCard, Globe2, LayoutDashboard, LifeBuoy, LogOut, Menu, Settings, Users, X, Star } from "lucide-react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { CustomerPortalContext } from "@/app/providers/CustomerPortalContext";
import { useCustomerAuth } from "@/app/providers/CustomerAuthProvider";
import { fetchCustomerDashboard, fetchCustomerEntitlements, fetchCustomerOnboarding } from "@/features/customer/customerApi";
import { fetchCustomerNotifications, fetchCustomerUnreadCount } from "@/features/customer/notificationApi";
import { apiClient } from "@/lib/apiClient";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CustomerSignOutDialog } from "@/components/CustomerSignOutDialog";
import { PortalHeaderFrame } from "@/components/PortalHeaderFrame";
import { portalNavigationItemClassName, portalNavigationSectionHeadingClassName, portalSidebarClassName } from "@/components/PortalNavigation";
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

export function CustomerPortalHeader({ unreadCount = 0, sidebarCollapsed, onToggleSidebar }: { unreadCount?: number; sidebarCollapsed: boolean; onToggleSidebar: () => void }) {
  return <PortalHeaderFrame brandHref="/" brandAction={<button aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? "Expand customer navigation" : "Collapse customer navigation"} className="hidden size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:inline-flex" onClick={onToggleSidebar} title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"} type="button">{sidebarCollapsed ? <ChevronRight aria-hidden="true" size={17}/> : <ChevronLeft aria-hidden="true" size={17}/>}</button>} actions={<><ThemeToggle /><Link aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} className="relative inline-flex size-10 items-center justify-center rounded-lg text-secondary-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/notifications" title="Notifications">
      <Bell aria-hidden="true" size={19} />
      {unreadCount > 0 && <span aria-hidden="true" className="absolute right-1 top-1 size-2 rounded-full bg-primary ring-2 ring-card"/>}
    </Link></>} />;
}

export function CustomerPortalNavigation({ pathname, unreadCount = 0, onNavigate, collapsed = false, onSignOut, signOutError }: {
  pathname: string; unreadCount?: number; onNavigate?: () => void; collapsed?: boolean; onSignOut: () => void; signOutError?: string;
}) {
  return <>
    <nav aria-label="Customer navigation" className="space-y-7 px-3 py-6">
      {sections.map((section) => <section aria-label={collapsed ? section.title : undefined} aria-labelledby={!collapsed ? `customer-nav-${section.title.replaceAll(" ", "-").toLowerCase()}` : undefined} key={section.title}>
        {!collapsed && <h2 className={portalNavigationSectionHeadingClassName} id={`customer-nav-${section.title.replaceAll(" ", "-").toLowerCase()}`}>{section.title}</h2>}
        <ul className="mt-2 space-y-1">{section.items.map(({ id, label, to, icon: Icon }) => {
          const active = navItemActive(id, pathname);
          const badge = id === "notifications" && unreadCount > 0 ? unreadCount > 99 ? "99+" : String(unreadCount) : undefined;
          return <li key={id}><Link aria-current={active ? "page" : undefined} aria-label={label} className={portalNavigationItemClassName(active, collapsed)} onClick={onNavigate} title={collapsed ? label : undefined} to={to}>
            <Icon aria-hidden="true" className="shrink-0" size={18} strokeWidth={1.8} />
            <span className={collapsed ? "sr-only" : "min-w-0 flex-1 truncate"}>{label}</span>
            {badge && !collapsed && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-primary">{badge}</span>}
            {id === "notifications" && unreadCount > 0 && collapsed && <span aria-label={`${unreadCount} unread`} className="absolute right-1 top-1 size-2 rounded-full bg-primary"/>}
          </Link></li>;
        })}</ul>
        {section.title === "Account" && <div className="mt-3 border-t border-border pt-3"><button aria-label="Sign Out" className={`flex min-h-11 w-full items-center ${collapsed ? "justify-center px-2" : "gap-3 px-3"} rounded-lg py-2 text-left text-[13px] font-medium text-secondary-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`} onClick={onSignOut} title={collapsed ? "Sign Out" : undefined} type="button"><LogOut aria-hidden="true" size={18} strokeWidth={1.8} /><span className={collapsed ? "sr-only" : ""}>Sign Out</span></button>{signOutError && <p className="px-3 pt-2 text-xs leading-5 text-rose-700" role="alert">{signOutError}</p>}</div>}
      </section>)}
    </nav>
  </>;
}

export function CustomerPortalLayout() {
  const auth = useCustomerAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof fetchCustomerDashboard>>>();
  const [needsFirstWebsite, setNeedsFirstWebsite] = useState(false);
  const [entitlements, setEntitlements] = useState<Awaited<ReturnType<typeof fetchCustomerEntitlements>>>();
  const [dashboardError, setDashboardError] = useState<string>();
  const [entitlementsError, setEntitlementsError] = useState<string>();
  const [notifications, setNotifications] = useState<Awaited<ReturnType<typeof fetchCustomerNotifications>>["notifications"]>([]);
  const [unreadCount, setUnreadCount] = useState<number>();
  const [notificationsError, setNotificationsError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpen = useRef(false);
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
    setDashboardError(undefined);
    setEntitlementsError(undefined);
    setLoading(true);
  }, [customerId]);

  useEffect(() => {
    let active = true;
    if (!dashboard && !entitlements) setLoading(true);
    const requestCustomerGeneration = customerGeneration.current;
    const onboardingRequest = customerId ? requestOnboarding(customerId) : Promise.reject(new Error("Customer session is unavailable."));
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
      mobileTriggerRef.current?.focus();
    }
    return () => { if (mobileOpen) document.body.style.overflow = previousOverflow; };
  }, [mobileOpen]);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  const supportNew = notifications.some((notification) => notification.type === "support_admin_reply" && !notification.readAt);
  const portalState = useMemo(() => ({ customerId, dashboard, needsFirstWebsite, entitlements, notifications, unreadCount, unreadSupport: supportNew, loading, dashboardError, entitlementsError, notificationsError, retry: () => setLoadVersion((version) => version + 1), getOnboarding, invalidateOnboarding, refreshOnboarding, refreshNotifications }), [customerId, dashboard, needsFirstWebsite, entitlements, notifications, unreadCount, supportNew, loading, dashboardError, entitlementsError, notificationsError, getOnboarding, invalidateOnboarding, refreshOnboarding, refreshNotifications]);

  const signOut = async () => {
    setSignOutBusy(true);
    setSignOutError(undefined);
    try { await confirmCustomerSignOut({ logout: async () => { await apiClient.post("/customer/logout"); }, clearSession: auth.clearSession, navigate: () => navigate("/customer/login", { replace: true }) }); setSignOutConfirmOpen(false); }
    catch { setSignOutError("Sign-out could not be confirmed. Please retry."); }
    finally { setSignOutBusy(false); }
  };

  const requestSignOut = () => { setSignOutError(undefined); setMobileOpen(false); setSignOutConfirmOpen(true); };
  const navigation = <CustomerPortalNavigation pathname={location.pathname} unreadCount={unreadCount} onNavigate={() => setMobileOpen(false)} onSignOut={requestSignOut} signOutError={signOutError} />;

  return <CustomerPortalContext.Provider value={portalState}>
    <div className="customer-portal min-h-screen w-full min-w-0 overflow-x-clip bg-background text-foreground">
      <div inert={mobileOpen}>
        <CustomerPortalHeader unreadCount={unreadCount} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed((value) => !value)} />
        <div className="flex min-h-[calc(100dvh-4rem)] min-w-0">
          <aside className={portalSidebarClassName(sidebarCollapsed)}>
            <div className="min-h-0 flex-1 overflow-y-auto"><CustomerPortalNavigation pathname={location.pathname} unreadCount={unreadCount} collapsed={sidebarCollapsed} onSignOut={requestSignOut} signOutError={signOutError}/></div>
          </aside>
          <div className="min-w-0 flex-1">
            <div className="flex min-h-11 items-center justify-between border-b border-border bg-background px-4 lg:hidden"><p className="text-xs font-medium text-muted-foreground">Customer workspace</p><button aria-expanded={mobileOpen} aria-haspopup="dialog" aria-controls="customer-navigation-drawer" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setMobileOpen(true)} ref={mobileTriggerRef} type="button"><Menu aria-hidden="true" size={17} />Menu</button></div>
            <main className="customer-portal-main mx-auto min-h-[calc(100dvh-6.75rem)] w-full max-w-[1440px] min-w-0 px-4 py-5 sm:px-6 sm:py-6 xl:px-8">{needsFirstWebsite && /^\/customer\/websites\/[^/]+\/(settings|analytics|reviews|team)$/u.test(location.pathname) ? <CustomerFirstWebsitePrompt loadError={dashboardError} onRetry={() => setLoadVersion((version) => version + 1)}/> : <Outlet />}</main>
          </div>
        </div>
      </div>
      {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden"><button aria-label="Close customer navigation" className="absolute inset-0 bg-black/45" onClick={() => setMobileOpen(false)} type="button"/><div aria-label="Customer navigation menu" aria-modal="true" className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] min-w-0 flex-col overflow-x-hidden overflow-y-auto border-r border-[#303030] bg-[#101010] text-white shadow-2xl" id="customer-navigation-drawer" onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); setMobileOpen(false); return; }
        if (event.key !== "Tab") return;
        const focusable = [...(drawerRef.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? [])];
        const first = focusable[0]; const last = focusable.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === drawerRef.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }} ref={drawerRef} role="dialog" tabIndex={-1}>
        <div className="flex min-h-14 items-center justify-between border-b border-[#303030] px-5"><p className="text-sm font-semibold text-white">Customer menu</p><button aria-label="Close customer navigation" className="inline-flex size-10 items-center justify-center rounded-lg text-[#B8B8B8] hover:bg-[#252525] hover:text-white focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMobileOpen(false)} ref={drawerCloseRef} type="button"><X size={18}/></button></div>
        <div className="min-h-0 flex-1">{navigation}</div>
      </div></div>}
      {signOutConfirmOpen && <CustomerSignOutDialog busy={signOutBusy} error={signOutError} onCancel={() => { if (!signOutBusy) setSignOutConfirmOpen(false); }} onConfirm={() => void signOut()} />}
    </div>
  </CustomerPortalContext.Provider>;
}
