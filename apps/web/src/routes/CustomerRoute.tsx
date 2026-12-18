import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { useCustomerAuth } from "@/app/providers/CustomerAuthProvider";

type State = "loading" | "ready" | "unauthenticated" | "error";

export function CustomerRoute() {
  const [state, setState] = useState<State>("loading");
  const location = useLocation();
  const customerAuth = useCustomerAuth();

  useEffect(() => {
    let active = true;
    void customerAuth.refresh().then((status) => {
      if (!active) return;
      setState(status === "authenticated" ? "ready" : status === "unauthenticated" ? "unauthenticated" : "error");
    });
    return () => { active = false; };
  }, [customerAuth.refresh]);

  if (state === "loading") return <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Checking your account…</div>;
  if (state === "unauthenticated") return <Navigate replace state={{ from: location.pathname }} to="/customer/login" />;
  if (state === "error") return <main className="mx-auto max-w-lg px-6 py-24 text-center"><h1 className="text-2xl font-semibold">We couldn’t check your account</h1><p className="mt-3 text-sm text-muted-foreground">Refresh the page or sign in again.</p><a className="mt-6 inline-block text-sm font-semibold text-primary" href="/customer/login">Customer sign in</a></main>;
  return <Outlet />;
}
