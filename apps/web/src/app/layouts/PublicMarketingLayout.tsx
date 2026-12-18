import { Outlet, useLocation } from "react-router";
import "@/styles/publicPageTransitions.css";

/** Light-only visual boundary for public marketing pages (the homepage and template previews). */
export function PublicMarketingLayout() {
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/u, "") || "/";
  const pageClass = normalizedPath === "/" ? " public-marketing--home" : "";
  return <div className={`public-marketing${pageClass}`}>
    <Outlet />
  </div>;
}
