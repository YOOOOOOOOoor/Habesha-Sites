import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import type { CustomerAuthStatus } from "@/app/providers/CustomerAuthContext";

export function CustomerAccountNavigation({ status, mobile = false, onNavigate, dashboardTo = "/customer/dashboard" }: {
  status: CustomerAuthStatus;
  mobile?: boolean;
  onNavigate?: () => void;
  dashboardTo?: "/customer/dashboard" | "/admin";
}) {
  if (status === "loading" || status === "error") return null;
  if (status === "authenticated") {
    return mobile
      ? <Link className="flex-1 rounded-full bg-primary px-4 py-3 text-center text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={onNavigate} to={dashboardTo}>Dashboard</Link>
      : <Link className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-raised transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={dashboardTo}>Dashboard <ArrowRight aria-hidden="true" size={15} /></Link>;
  }
  return mobile ? <>
    <Link className="flex-1 rounded-full border border-border px-4 py-3 text-center text-sm font-semibold text-foreground transition hover:bg-muted" onClick={onNavigate} to="/customer/login">Sign in</Link>
    <Link className="flex-1 rounded-full bg-primary px-4 py-3 text-center text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={onNavigate} to="/customer/register">Get started</Link>
  </> : <>
    <Link className="px-3 py-2 text-sm font-medium text-secondary-foreground transition hover:text-primary" to="/customer/login">Sign in</Link>
    <Link className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-raised transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/register">Get started <ArrowRight aria-hidden="true" size={15} /></Link>
  </>;
}
