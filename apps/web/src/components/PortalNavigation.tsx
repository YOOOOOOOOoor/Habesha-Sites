/**
 * Class names shared by the admin and customer sidebars. Width, the icon-rail
 * state, count dots and the edge toggle are styled in global.css under
 * .portal-sidebar so both portals behave identically.
 */
export function portalSidebarClassName(collapsed: boolean) {
  return `portal-sidebar ${collapsed ? "portal-sidebar--collapsed" : ""}`;
}

export function portalNavigationItemClassName(active: boolean, _collapsed?: boolean) {
  return `portal-nav-item ${active ? "portal-nav-item--active" : ""}`;
}

export const portalNavigationSectionHeadingClassName = "portal-nav-title";

/** Count after a label; becomes a brass dot while the sidebar is collapsed. */
export const portalNavigationCountClassName = "portal-nav-count";
