import { useEffect } from "react";
import { Outlet } from "react-router";
import { useAuth } from "@/app/providers/AuthProvider";
import { NotFoundPage } from "@/routes/NotFoundPage";

/**
 * Administrator pages. Visitors without an administrator session see the ordinary not-found page (the
 * server answers 404 too), so the admin area and its sign-in path are never advertised.
 */
export function AdminRoute() {
  const auth = useAuth();

  useEffect(() => {
    if (auth.status === "loading") void auth.refresh();
  }, [auth.status, auth.refresh]);

  if (auth.status === "loading") {
    return <p className="mx-auto max-w-xl px-6 py-16 text-muted-foreground">Loading…</p>;
  }
  if (auth.status === "error") {
    return (
      <section className="mx-auto max-w-xl px-6 py-16" role="alert">
        <h1 className="text-xl font-semibold">Could not verify your session</h1>
        <p className="mt-2 text-muted-foreground">{auth.error}</p>
        <button className="mt-5 rounded-lg bg-primary px-4 py-2 text-primary-foreground" onClick={() => void auth.refresh()}>
          Try again
        </button>
      </section>
    );
  }
  if (auth.status !== "authenticated") return <NotFoundPage />;
  return <Outlet />;
}
