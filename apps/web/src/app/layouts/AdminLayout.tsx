import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Activity, BadgeDollarSign, Building2, ChartNoAxesCombined, ChevronLeft, ChevronRight, ClipboardCheck, CreditCard, FileText, Globe2, Home, LayoutDashboard, LogOut, Mail, Menu, PanelsTopLeft, Plus, Users, X } from "lucide-react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "@/app/providers/AuthProvider";
import { getAdminDestination, isWebsiteEditorRoute } from "./adminNavigation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PortalBrandMark, PortalHeaderFrame } from "@/components/PortalHeaderFrame";
import { portalNavigationItemClassName, portalNavigationSectionHeadingClassName, portalSidebarClassName } from "@/components/PortalNavigation";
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
  return <nav aria-label="Admin navigation" className={`space-y-7 py-6 ${collapsed ? "px-2" : "px-3"}`}>
    {adminSections.map((section) => <section aria-label={collapsed ? section.title : undefined} aria-labelledby={!collapsed ? `admin-nav-${section.title.replaceAll(" ", "-").replaceAll("&", "and").toLowerCase()}` : undefined} key={section.title}>
      {!collapsed && <h2 className={portalNavigationSectionHeadingClassName} id={`admin-nav-${section.title.replaceAll(" ", "-").replaceAll("&", "and").toLowerCase()}`}>{section.title}</h2>}
      <ul className={`${collapsed ? "" : "mt-2"} space-y-1`}>{section.items.map(({ to, label, icon: Icon }) => {
        const active = getAdminDestination(pathname) === getAdminDestination(to);
        const count=label==="Overview"?((counts?.paymentReviews ?? 0)+(counts?.supportUnread ?? 0)):label==="Payments"?counts?.paymentReviews:label==="Publishing Approval"?counts?.publicationApprovals:label==="Support Inbox"?counts?.supportUnread:undefined;
        const countDescription=label==="Overview"?"pending payments and unread support items":label==="Payments"?"pending reviews":label==="Publishing Approval"?"pending approvals":"unread support items";
        return <li key={to}><Link aria-current={active ? "page" : undefined} aria-label={count!==undefined&&count>0?`${label}, ${count} ${countDescription}`:label} onClick={onNavigate} title={collapsed ? label : undefined} to={to} className={portalNavigationItemClassName(active, collapsed)}><Icon aria-hidden="true" className="shrink-0" size={18} strokeWidth={1.8}/><span aria-hidden={collapsed || undefined} className={`admin-nav-label ${collapsed ? "admin-nav-label--collapsed" : "flex-1"}`}>{label}</span>{count!==undefined&&count>0&&<span aria-hidden="true" className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{count>99?"99+":count}</span>}</Link></li>;
      })}</ul>
    </section>)}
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [logoutError, setLogoutError] = useState<string>();
  const [sidebarCounts, setSidebarCounts] = useState<AdminSidebarCounts>();
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const editorDrawerRef = useRef<HTMLElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerCloseRef = useRef<HTMLButtonElement>(null);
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
    else if (mobileWasOpen.current) mobileTriggerRef.current?.focus();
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
    try { await auth.logout(); navigate("/admin/login", { replace: true }); }
    catch { setLogoutError("Sign-out could not be confirmed. Please retry."); }
  };

  const sidebarFooter = (collapsed: boolean) => <div className="shrink-0 border-t border-border p-3">
    <Link aria-label="Create website" className={`flex min-h-11 items-center ${collapsed ? "justify-center px-2" : "gap-3 px-3"} rounded-lg bg-primary py-2 text-[13px] font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`} onClick={closeMobile} title={collapsed ? "Create website" : undefined} to="/admin/websites/new"><Plus aria-hidden="true" size={18}/><span className={collapsed ? "sr-only" : ""}>Create website</span></Link>
    <div className="mt-3 border-t border-border pt-3"><p className={`truncate text-[10px] text-muted-foreground ${collapsed ? "sr-only" : "px-3"}`}>Signed in as</p><p className={`truncate text-xs font-medium text-foreground ${collapsed ? "sr-only" : "mt-1 px-3"}`} title={auth.admin?.email}>{auth.admin?.email ?? "Administrator"}</p><button aria-label="Sign out" className={`${portalNavigationItemClassName(false, collapsed)} mt-2 w-full text-left`} onClick={() => void signOut()} title={collapsed ? "Sign out" : undefined} type="button"><LogOut aria-hidden="true" size={18} strokeWidth={1.8}/><span className={collapsed ? "sr-only" : ""}>Sign out</span></button>{logoutError && <p className={`px-3 pt-2 text-xs leading-5 text-rose-700 ${collapsed ? "sr-only" : ""}`} role="alert">{logoutError}</p>}</div>
  </div>;
  const sidebarNavigation = (collapsed: boolean) => <><div aria-label="Scrollable admin navigation" className="admin-sidebar-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto" role="region" tabIndex={0}><AdminSidebarNavigation collapsed={collapsed} counts={sidebarCounts} onNavigate={closeMobile} pathname={location.pathname}/></div>{sidebarFooter(collapsed)}</>;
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
      <aside aria-label={mobileOpen ? "Admin navigation menu" : undefined} aria-modal={mobileOpen ? true : undefined} className={`fixed inset-y-0 left-0 z-40 flex w-[min(20rem,88vw)] flex-col border-r border-[#303030] bg-[#101010] text-white transition-[width,transform] duration-200 ease-out lg:z-10 lg:visible lg:translate-x-0 ${mainSidebarCollapsed ? "lg:w-[4.5rem]" : "lg:w-[15.5rem]"} ${mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full"}`} id="admin-navigation-drawer" onKeyDown={focusDrawer} ref={editorDrawerRef} role={mobileOpen ? "dialog" : undefined} tabIndex={mobileOpen ? -1 : undefined}>
        <div className={`flex h-14 shrink-0 items-center ${mainSidebarCollapsed && !mobileOpen ? "justify-center gap-1 px-1" : "gap-2 px-3"}`}>
          <Link aria-label="Habesha Sites home" className="flex min-w-0 items-center gap-2 rounded-lg text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/admin"><PortalBrandMark compact/><span className={`truncate text-sm font-semibold tracking-tight ${mainSidebarCollapsed && !mobileOpen ? "sr-only" : ""}`}>Habesha Sites</span></Link>
          <button aria-label="Close navigation" className="ml-auto rounded-lg p-2 text-secondary-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:hidden" onClick={closeMobile} ref={mobileDrawerCloseRef} type="button"><X size={18}/></button>
        </div>
        {sidebarNavigation(mainSidebarCollapsed && !mobileOpen)}
      </aside>
      <div className={`flex h-full min-h-0 min-w-0 flex-col overflow-hidden transition-[margin] duration-200 ease-out ${mainSidebarCollapsed ? "lg:ml-[4.5rem]" : "lg:ml-[15.5rem]"}`}>
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-3 lg:hidden"><button aria-label="Open admin navigation" aria-expanded={mobileOpen} aria-haspopup="dialog" aria-controls="admin-navigation-drawer" className="rounded-lg p-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMobileOpen(true)} ref={mobileTriggerRef} type="button"><Menu size={19}/></button><p className="text-sm font-semibold">{pageTitle(location.pathname)}</p></header>
        <main className="admin-editor-main w-full min-h-0 min-w-0 flex-1 overflow-hidden px-0 py-0"><Outlet /></main>
      </div>
    </> : <>
      <div inert={mobileOpen}>
        <PortalHeaderFrame brandHref="/admin" brandCaption="Platform administration" brandAction={<button aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? "Expand admin navigation" : "Collapse admin navigation"} className="hidden size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:inline-flex" onClick={() => setSidebarCollapsed(value => !value)} title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"} type="button">{sidebarCollapsed ? <ChevronRight aria-hidden="true" size={17}/> : <ChevronLeft aria-hidden="true" size={17}/>}</button>} actions={<ThemeToggle/>} />
        <div className="flex min-h-[calc(100dvh-4rem)] min-w-0">
          <aside className={portalSidebarClassName(sidebarCollapsed)}>
            {sidebarNavigation(sidebarCollapsed)}
          </aside>
          <div className="min-w-0 flex-1">
            <div className="flex min-h-11 items-center justify-between border-b border-border bg-background px-4 lg:hidden"><p className="text-xs font-medium text-muted-foreground">Admin workspace</p><button aria-expanded={mobileOpen} aria-haspopup="dialog" aria-controls="admin-navigation-drawer" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setMobileOpen(true)} ref={mobileTriggerRef} type="button"><Menu aria-hidden="true" size={17}/>Menu</button></div>
            <main className="mx-auto min-h-[calc(100dvh-6.75rem)] w-full max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8 lg:px-9"><Outlet /></main>
          </div>
        </div>
      </div>
      {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden"><button aria-label="Close admin navigation backdrop" className="absolute inset-0 bg-black/45" onClick={closeMobile} type="button"/><div aria-label="Admin navigation menu" aria-modal="true" className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] min-w-0 flex-col overflow-x-hidden overflow-y-auto border-r border-[#303030] bg-[#101010] text-white shadow-2xl" id="admin-navigation-drawer" onKeyDown={focusDrawer} ref={mobileDrawerRef} role="dialog" tabIndex={-1}><div className="flex min-h-14 items-center justify-between border-b border-[#303030] px-5"><p className="text-sm font-semibold text-white">Admin menu</p><button aria-label="Close admin navigation" className="inline-flex size-10 items-center justify-center rounded-lg text-[#B8B8B8] hover:bg-[#252525] hover:text-white focus-visible:outline-2 focus-visible:outline-ring" onClick={closeMobile} ref={mobileDrawerCloseRef} type="button"><X size={18}/></button></div><div className="min-h-0 flex-1">{sidebarNavigation(false)}</div></div></div>}
    </>}
  </div>;
}
