import { Outlet, useLocation } from "react-router";
import "@/styles/publicPageTransitions.css";

/** Visual boundary for public marketing pages: template previews are light-only; the homepage follows the theme. */
export function PublicMarketingLayout() {
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/u, "") || "/";
  const pageClass = normalizedPath === "/" ? " public-marketing--home" : "";
  return <div className={`public-marketing${pageClass}`}>
    <Outlet />
  </div>;
}
