import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useCustomerAuth } from "@/app/providers/CustomerAuthProvider";
import { apiClient } from "@/lib/apiClient";
import { fetchCustomerUnreadCount } from "@/features/customer/notificationApi";
import { CustomerPortalNavigation } from "@/app/layouts/CustomerPortalLayout";
import { PortalBrandMark } from "@/components/PortalHeaderFrame";

export function CustomerWebsiteEditorLayout() {
  const auth = useCustomerAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchCustomerUnreadCount().then(({ unreadCount: count }) => {
      if (active) setUnreadCount(count);
    }).catch(() => {
      if (active) setUnreadCount(0);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => { setMobileNavigationOpen(false); }, [location.pathname]);

  const signOut = async () => {
    setError("");
    try { await apiClient.post("/customer/logout"); auth.clearSession(); navigate("/customer/login", { replace: true }); }
    catch { setError("Sign-out could not be confirmed. Please retry."); }
  };
  const navigation = (collapsed: boolean, onNavigate?: () => void) => <CustomerPortalNavigation
    collapsed={collapsed}
    pathname={location.pathname}
    unreadCount={unreadCount}
    onNavigate={onNavigate}
    onSignOut={() => { onNavigate?.(); void signOut(); }}
  />;

  return <div className="customer-editor-portal flex h-dvh min-h-0 min-w-0 overflow-hidden bg-background text-foreground">
    <aside aria-label="Customer workspace navigation" className="hidden w-[4.5rem] shrink-0 flex-col border-r border-border bg-card lg:flex">
      <div className="flex min-h-12 items-center justify-center"><Link aria-label="Habesha Sites home" className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/"><PortalBrandMark brand /></Link></div>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">{navigation(true)}</div>
    </aside>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-h-11 shrink-0 items-center justify-between gap-2 bg-card px-3 lg:hidden">
        <Link aria-label="Habesha Sites home" className="inline-flex min-w-0 items-center gap-2 rounded-lg text-xs font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/"><PortalBrandMark brand compact /><span className="truncate">Habesha Sites</span></Link>
        <div className="flex shrink-0 items-center gap-2"><button aria-expanded={mobileNavigationOpen} aria-haspopup="dialog" aria-controls="customer-editor-navigation-drawer" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setMobileNavigationOpen(true)} type="button"><Menu aria-hidden="true" size={16} />Menu</button></div>
      </header>
      {error && <p className="shrink-0 bg-rose-50 px-4 py-2 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-100" role="alert">{error}</p>}
      <main className="min-h-0 min-w-0 flex-1 overflow-hidden"><Outlet /></main>
    </div>
    {mobileNavigationOpen && <div className="fixed inset-0 z-[70] lg:hidden"><button aria-label="Close customer navigation" className="absolute inset-0 bg-black/45" onClick={() => setMobileNavigationOpen(false)} type="button"/><div aria-label="Customer navigation menu" aria-modal="true" className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] min-w-0 flex-col overflow-x-hidden overflow-y-auto border-r border-border bg-card shadow-2xl" id="customer-editor-navigation-drawer" role="dialog">
      <div className="flex min-h-14 items-center justify-between border-b border-border px-5"><p className="text-sm font-semibold">Customer menu</p><button aria-label="Close customer navigation" className="inline-flex size-10 items-center justify-center rounded-lg text-secondary-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMobileNavigationOpen(false)} type="button"><X aria-hidden="true" size={18}/></button></div>
      <div className="min-h-0 flex-1">{navigation(false, () => setMobileNavigationOpen(false))}</div>
    </div></div>}
  </div>;
}
