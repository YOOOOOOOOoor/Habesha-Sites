import { useLayoutEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { PublicMarketingNavigation } from "@/features/marketing/PublicMarketingNavigation";
import "@/styles/publicPageTransitions.css";

/** Light-only visual boundary for public marketing pages. */
export function PublicMarketingLayout() {
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/u, "") || "/";
  const previousPath = useRef(normalizedPath);
  const [transitioning, setTransitioning] = useState(false);
  const isLandingPage = normalizedPath === "/" || normalizedPath === "/templates";

  useLayoutEffect(() => {
    const from = previousPath.current;
    previousPath.current = normalizedPath;
    const isLandingTransition = (from === "/" || from === "/templates") && isLandingPage && from !== normalizedPath;
    if (!isLandingTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTransitioning(false);
      return;
    }

    setTransitioning(true);
    const timer = window.setTimeout(() => setTransitioning(false), 240);
    return () => window.clearTimeout(timer);
  }, [isLandingPage, normalizedPath]);

  const pageClass = normalizedPath === "/" ? "public-marketing--home" : normalizedPath === "/templates" ? "public-marketing--templates" : "";
  return <div className={`public-marketing ${pageClass}${transitioning ? " public-marketing--transitioning" : ""}`}>
    {/* The homepage renders its own navigation; the templates gallery relies on this one. */}
    {normalizedPath === "/templates" && <PublicMarketingNavigation currentPage="templates" />}
    <Outlet />
    {transitioning && <div aria-label="Loading Ethio Sites page" className="public-route-transition" role="status"><div className="public-route-transition__brand"><span aria-hidden="true">E</span><strong>Ethio Sites</strong></div><span aria-hidden="true" className="public-route-transition__indicator" /></div>}
  </div>;
}
