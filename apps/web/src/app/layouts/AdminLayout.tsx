import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type Ref } from "react";
import { Activity, BadgeDollarSign, Building2, ChartNoAxesCombined, ClipboardCheck, CreditCard, FileText, Globe2, Home, LayoutDashboard, LogOut, Mail, Menu, PanelsTopLeft, Plus, Users, X } from "lucide-react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "@/app/providers/AuthProvider";
import { getAdminDestination, isWebsiteEditorRoute } from "./adminNavigation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PortalHeaderFrame, PortalSidebarBrand, portalInitials } from "@/components/PortalHeaderFrame";
import { portalNavigationCountClassName, portalNavigationItemClassName, portalNavigationSectionHeadingClassName, portalSidebarClassName } from "@/components/PortalNavigation";
import { PortalSidebarToggle, PortalSidebarTooltips, usePortalSidebarCollapsed } from "@/components/PortalSidebar";
import { buttonClassName } from "@/components/ui/button";
import { fetchAdminOverview } from "@/features/admin/adminApi";
import { fetchAdminSupportUnreadCount } from "@/features/admin/adminSupportApi";

type AdminNavItem = { to: string; label: string; icon: typeof LayoutDashboard };
type AdminSidebarCounts = { paymentReviews: number; publicationApprovals: number; supportUnread: number };
const adminSections: { title: string; items: AdminNavItem[] }[] = [
  { title: "Main", items: [
    { to: "/admin", label: "Overview", icon: LayoutDashboard },
    { to: "/admin/analytics", label: "Analytics", icon: ChartNoAxesCombined },
  ] },
  { title: "Website Management", items: [
    { to: "/admin/websites", label: "Websites", icon: Globe2 },
    { to: "/admin/websites/new", label: "Create Website", icon: Plus },
    { to: "/admin/templates", label: "Templates & Defaults", icon: PanelsTopLeft },
    { to: "/admin/publishing-approval", label: "Publishing Approval", icon: ClipboardCheck },
    { to: "/admin/homepage", label: "Home Page", icon: Home },
  ] },
  { title: "Customers & Support", items: [
    { to: "/admin/customers", label: "Customers", icon: Users },
    { to: "/admin/support", label: "Support Inbox", icon: FileText },
  ] },
  { title: "Billing & Plans", items: [
    { to: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard },
    { to: "/admin/payments", label: "Payments", icon: BadgeDollarSign },
    { to: "/admin/payment-accounts", label: "Payment Accounts", icon: Building2 },
  ] },
  { title: "System", items: [
    { to: "/admin/activity", label: "Activity Logs", icon: Activity },
    { to: "/admin/email-deliveries", label: "Email Delivery", icon: Mail },
  ] },
];

export function AdminSidebarNavigation({ pathname, collapsed = false, onNavigate, counts }: { pathname: string; collapsed?: boolean; onNavigate?: () => void; counts?: Partial<AdminSidebarCounts> }) {
  return <nav aria-label="Admin navigation" className="portal-nav">
    {adminSections.map((section) => { const headingId = `admin-nav-${section.title.replaceAll(" ", "-").replaceAll("&", "and").toLowerCase()}`; return <section aria-labelledby={headingId} key={section.title}>
      <h2 className={portalNavigationSectionHeadingClassName} id={headingId}>{section.title}</h2>
      <ul>{section.items.map(({ to, label, icon: Icon }) => {
        const active = getAdminDestination(pathname) === getAdminDestination(to);
        const count=label==="Overview"?((counts?.paymentReviews ?? 0)+(counts?.supportUnread ?? 0)):label==="Payments"?counts?.paymentReviews:label==="Publishing Approval"?counts?.publicationApprovals:label==="Support Inbox"?counts?.supportUnread:undefined;
        const countDescription=label==="Overview"?"pending payments and unread support items":label==="Payments"?"pending reviews":label==="Publishing Approval"?"pending approvals":"unread support items";
        const shownCount=count!==undefined&&count>0?(count>99?"99+":String(count)):undefined;
        return <li key={to}><Link aria-current={active ? "page" : undefined} aria-label={shownCount?`${label}, ${count} ${countDescription}`:label} className={portalNavigationItemClassName(active, collapsed)} data-count={shownCount} data-tip={label} onClick={onNavigate} to={to}><Icon aria-hidden="true" size={18} strokeWidth={1.8}/><span aria-hidden={collapsed || undefined} className={collapsed ? "sr-only" : "portal-nav-label"}>{label}</span>{shownCount&&<span aria-hidden="true" className={portalNavigationCountClassName}>{shownCount}</span>}</Link></li>;
      })}</ul>
    </section>; })}
  </nav>;
}

const adminTabs = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard },
  { to: "/admin/websites", label: "Websites", icon: Globe2 },
  { to: "/admin/payments", label: "Payments", icon: BadgeDollarSign },
  { to: "/admin/support", label: "Support", icon: FileText },
] as const;

/** Phones and small tablets: the busiest admin sections and "More" (the full navigation drawer) at the bottom. */
export function AdminTabBar({ pathname, counts, menuOpen, onOpenMenu, menuRef }: { pathname: string; counts?: Partial<AdminSidebarCounts>; menuOpen: boolean; onOpenMenu: () => void; menuRef?: Ref<HTMLButtonElement> }) {
  const current = getAdminDestination(pathname);
  const anyActive = adminTabs.some(({ to }) => getAdminDestination(to) === current);
  return <nav aria-label="Admin sections" className="portal-tabbar">
    {adminTabs.map(({ to, label, icon: Icon }) => {
      const active = getAdminDestination(to) === current;
      const count = label === "Payments" ? counts?.paymentReviews : label === "Support" ? counts?.supportUnread : undefined;
      return <Link aria-current={active ? "page" : undefined} className="portal-tabbar-item" key={to} to={to}>
        <Icon aria-hidden="true" size={22} strokeWidth={1.8}/>
        {count !== undefined && count > 0 && <span className="portal-tabbar-dot"><span className="sr-only">{count} waiting</span></span>}
        <span>{label}</span>
      </Link>;
    })}
    <button aria-controls="admin-navigation-drawer" aria-expanded={menuOpen} aria-haspopup="dialog" className="portal-tabbar-item" data-active={anyActive ? undefined : "true"} onClick={onOpenMenu} ref={menuRef} type="button"><Menu aria-hidden="true" size={22} strokeWidth={1.8}/><span>More</span></button>
  </nav>;
}

function pageTitle(pathname: string) {
  const titleByPath: Record<string, string> = {
      overview: "Overview", analytics: "Analytics", templates: "Templates & Defaults", websites: "Websites", create: "Create Website", homepage: "Home Page", subscriptions: "Subscriptions",
    customers: "Customers", payments: "Payments", accounts: "Payment Accounts", publishing: "Publishing Approval", activity: "Activity Logs", support: "Support Inbox", emailDeliveries: "Email Delivery",
  };
  return titleByPath[getAdminDestination(pathname)] ?? "Overview";
}

export function AdminLayout() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, toggleSidebar] = usePortalSidebarCollapsed();
  const [logoutError, setLogoutError] = useState<string>();
  const [sidebarCounts, setSidebarCounts] = useState<AdminSidebarCounts>();
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const editorDrawerRef = useRef<HTMLElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerCloseRef = useRef<HTMLButtonElement>(null);
  const tabMenuRef = useRef<HTMLButtonElement>(null);
  const desktopSidebarRef = useRef<HTMLElement>(null);
  const mobileWasOpen = useRef(false);
  const isEditorRoute = isWebsiteEditorRoute(location.pathname);
  const mainSidebarCollapsed = isEditorRoute ? true : sidebarCollapsed;

  const closeMobile = () => setMobileOpen(false);
  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeMobile(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);
  useEffect(() => {
    if (mobileOpen) {
      if (isEditorRoute) mobileDrawerCloseRef.current?.focus();
      else mobileDrawerRef.current?.querySelector<HTMLElement>('a[href],button:not([disabled])')?.focus();
    }
    else if (mobileWasOpen.current) (mobileTriggerRef.current?.offsetParent ? mobileTriggerRef.current : tabMenuRef.current ?? mobileTriggerRef.current)?.focus();
    mobileWasOpen.current = mobileOpen;
  }, [mobileOpen, isEditorRoute]);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => {
    let alive = true;
    let pending = false;
    const refresh = async () => { if (pending) return; pending = true; try { const [overview, supportUnread] = await Promise.all([fetchAdminOverview(), fetchAdminSupportUnreadCount()]); if (alive) setSidebarCounts({ paymentReviews: overview.payments_pending, publicationApprovals: overview.publication_pending, supportUnread }); } catch { /* Keep the last known queue counts during transient network errors. */ } finally { pending = false; } };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    window.addEventListener("focus", refresh);
    const pathnameHandler = () => void refresh();
    window.addEventListener("popstate", pathnameHandler);
    window.addEventListener("admin-work-queue-updated", refresh);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener("focus", refresh); window.removeEventListener("popstate", pathnameHandler); window.removeEventListener("admin-work-queue-updated", refresh); };
  }, [location.pathname]);
  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [mobileOpen]);

  const signOut = async () => {
    setLogoutError(undefined);
    try { await auth.logout(); navigate("/gentesyor/login", { replace: true }); }
    catch { setLogoutError("Sign-out could not be confirmed. Please retry."); }
  };

  const adminEmail = auth.admin?.email;
  const sidebarFooter = (collapsed: boolean) => <div className="portal-sidebar-foot">
    <div className="portal-user" data-tip={adminEmail ?? "Administrator"}><span aria-hidden="true" className="portal-avatar">{portalInitials(adminEmail)}</span><span className="grid min-w-0"><span className="truncate text-[13px] font-semibold text-foreground" title={adminEmail}>{adminEmail ?? "Administrator"}</span><span className="text-xs text-muted-foreground">Signed in as administrator</span></span></div>
    <button aria-label="Sign out" className={`${portalNavigationItemClassName(false, collapsed)}`} data-tip="Sign out" onClick={() => void signOut()} type="button"><LogOut aria-hidden="true" size={18} strokeWidth={1.8}/><span className={collapsed ? "sr-only" : "portal-nav-label"}>Sign out</span></button>
    {logoutError && <p className={`px-2 pt-1 text-xs leading-5 text-danger ${collapsed ? "sr-only" : ""}`} role="alert">{logoutError}</p>}
  </div>;
  const sidebarNavigation = (collapsed: boolean) => <><div aria-label="Scrollable admin navigation" className="portal-sidebar-scroll" role="region" tabIndex={-1}><AdminSidebarNavigation collapsed={collapsed} counts={sidebarCounts} onNavigate={closeMobile} pathname={location.pathname}/></div>{sidebarFooter(collapsed)}</>;
  const focusDrawer = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") { event.preventDefault(); closeMobile(); return; }
    if (event.key !== "Tab") return;
    const drawer = isEditorRoute ? editorDrawerRef.current : mobileDrawerRef.current;
    const focusable = [...(drawer?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? [])].filter(node => node.getClientRects().length > 0);
    const first = focusable[0]; const last = focusable.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === drawer)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };

  return <div className={`admin-portal min-h-screen w-full min-w-0 overflow-x-clip bg-background text-foreground ${isEditorRoute ? "customer-editor-portal h-dvh overflow-hidden" : ""}`} data-editor-sidebar={isEditorRoute ? mainSidebarCollapsed ? "collapsed" : "expanded" : undefined}>
    {isEditorRoute ? <>
      {mobileOpen && <button aria-label="Close navigation backdrop" className="fixed inset-0 z-30 bg-black/45 lg:hidden" onClick={closeMobile} type="button"/>}
      <aside aria-label={mobileOpen ? "Admin navigation menu" : undefined} aria-modal={mobileOpen ? true : undefined} className={`fixed inset-y-0 left-0 z-40 flex w-[min(20rem,88vw)] flex-col border-r border-border bg-sidebar text-foreground transition-[width,transform] duration-200 ease-out lg:z-10 lg:visible lg:translate-x-0 ${mainSidebarCollapsed ? "lg:w-[4.25rem]" : "lg:w-[15.75rem]"} ${mainSidebarCollapsed && !mobileOpen ? "portal-sidebar--collapsed" : ""} ${mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full"}`} id="admin-navigation-drawer" onKeyDown={focusDrawer} ref={editorDrawerRef} role={mobileOpen ? "dialog" : undefined} tabIndex={mobileOpen ? -1 : undefined}>
        <div className="relative">
          <PortalSidebarBrand caption="Platform administration" href="/admin" label="Ethio Sites"/>
          <button aria-label="Close navigation" className="absolute right-3 top-3 rounded-lg p-2 text-secondary-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:hidden" onClick={closeMobile} ref={mobileDrawerCloseRef} type="button"><X size={18}/></button>
        </div>
        {sidebarNavigation(mainSidebarCollapsed && !mobileOpen)}
        <PortalSidebarTooltips collapsed={mainSidebarCollapsed && !mobileOpen} containerRef={editorDrawerRef}/>
      </aside>
      <div className={`flex h-full min-h-0 min-w-0 flex-col overflow-hidden transition-[margin] duration-200 ease-out ${mainSidebarCollapsed ? "lg:ml-[4.25rem]" : "lg:ml-[15.75rem]"}`}>
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-3 lg:hidden"><button aria-label="Open admin navigation" aria-expanded={mobileOpen} aria-haspopup="dialog" aria-controls="admin-navigation-drawer" className="rounded-lg p-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMobileOpen(true)} ref={mobileTriggerRef} type="button"><Menu size={19}/></button><p className="text-sm font-semibold">{pageTitle(location.pathname)}</p></header>
        <main className="admin-editor-main w-full min-h-0 min-w-0 flex-1 overflow-hidden px-0 py-0"><Outlet /></main>
      </div>
    </> : <>
      <div className="portal-frame" data-collapsed={sidebarCollapsed} inert={mobileOpen}>
        <aside aria-label="Admin sidebar" className={portalSidebarClassName(sidebarCollapsed)} id="admin-sidebar" ref={desktopSidebarRef}>
          <PortalSidebarBrand caption="Platform administration" href="/admin" label="Ethio Sites"/>
          <PortalSidebarToggle aria-label={sidebarCollapsed ? "Expand admin navigation" : "Collapse admin navigation"} collapsed={sidebarCollapsed} controls="admin-sidebar" onToggle={toggleSidebar}/>
          {sidebarNavigation(sidebarCollapsed)}
          <PortalSidebarTooltips collapsed={sidebarCollapsed} containerRef={desktopSidebarRef}/>
        </aside>
        <div className="portal-content">
          <PortalHeaderFrame brandHref="/admin" section="Admin" sectionHref="/admin" title={pageTitle(location.pathname)} leading={<button aria-controls="admin-navigation-drawer" aria-expanded={mobileOpen} aria-haspopup="dialog" aria-label="Open admin navigation" className="hidden size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setMobileOpen(true)} ref={mobileTriggerRef} type="button"><Menu aria-hidden="true" size={18}/></button>} actions={<><ThemeToggle/>{/* The overview, websites and website creation pages already offer Create Website, so the top bar omits it there. */}{!["/admin", "/admin/websites", "/admin/websites/new"].includes(location.pathname.replace(/\/+$/u, "")) && <Link aria-label="Create website" className={buttonClassName({ className: "max-sm:w-10 max-sm:px-0" })} to="/admin/websites/new"><Plus aria-hidden="true" size={16}/><span className="max-sm:sr-only">Create website</span></Link>}</>} />
          <main className="portal-main min-h-[calc(100dvh-4rem)] px-4 py-6 sm:px-7 sm:py-8 lg:px-9"><Outlet /></main>
          <AdminTabBar counts={sidebarCounts} menuOpen={mobileOpen} menuRef={tabMenuRef} onOpenMenu={() => setMobileOpen(true)} pathname={location.pathname}/>
        </div>
      </div>
      {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden"><button aria-label="Close admin navigation backdrop" className="absolute inset-0 bg-black/45" onClick={closeMobile} type="button"/><div aria-label="Admin navigation menu" aria-modal="true" className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] min-w-0 flex-col overflow-x-hidden overflow-y-auto border-r border-border bg-sidebar text-foreground shadow-overlay" id="admin-navigation-drawer" onKeyDown={focusDrawer} ref={mobileDrawerRef} role="dialog" tabIndex={-1}><div className="relative"><PortalSidebarBrand caption="Platform administration" href="/admin" label="Ethio Sites"/><button aria-label="Close admin navigation" className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-lg text-secondary-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={closeMobile} ref={mobileDrawerCloseRef} type="button"><X size={18}/></button></div><div className="flex min-h-0 flex-1 flex-col">{sidebarNavigation(false)}</div></div></div>}
    </>}
  </div>;
}
