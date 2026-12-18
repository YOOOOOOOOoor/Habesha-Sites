import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Shared by the admin and customer portals; read before first paint by public/theme-init.js. */
export const PORTAL_SIDEBAR_STORAGE_KEY = "ethio-sidebar";

function readStoredCollapsed() {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.sidebar === "collapsed";
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName);
}

/**
 * Desktop sidebar state: remembered across visits and pages, toggled by the edge
 * button or the "[" key (ignored while typing or with a modifier key held).
 */
export function usePortalSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(readStoredCollapsed);
  const toggle = useCallback(() => setCollapsed((value) => !value), []);
  useEffect(() => {
    document.documentElement.dataset.sidebar = collapsed ? "collapsed" : "expanded";
    try { localStorage.setItem(PORTAL_SIDEBAR_STORAGE_KEY, collapsed ? "collapsed" : "expanded"); } catch { /* Storage can be unavailable; the state still applies for this visit. */ }
  }, [collapsed]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "[" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
  return [collapsed, toggle];
}

/** Small round control on the sidebar's right edge. */
export function PortalSidebarToggle({ collapsed, onToggle, controls, "aria-label": ariaLabel }: { collapsed: boolean; onToggle: () => void; controls: string; "aria-label": string }) {
  return <button aria-controls={controls} aria-expanded={!collapsed} aria-label={ariaLabel} className="portal-sidebar-toggle" data-kbd="[" data-tip={collapsed ? "Expand sidebar" : "Collapse sidebar"} data-tip-always="" onClick={onToggle} type="button">
    {collapsed ? <ChevronRight aria-hidden="true" size={14} strokeWidth={2.2}/> : <ChevronLeft aria-hidden="true" size={14} strokeWidth={2.2}/>}
  </button>;
}

/**
 * One fixed tooltip for a sidebar. Items describe themselves with data-tip and an
 * optional data-count; tips show on hover and keyboard focus while the sidebar is
 * collapsed (always for items marked data-tip-always). The tooltip is decorative:
 * every item already has an accessible name.
 */
export function PortalSidebarTooltips({ containerRef, collapsed }: { containerRef: RefObject<HTMLElement | null>; collapsed: boolean }) {
  const tipRef = useRef<HTMLDivElement>(null);
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  useEffect(() => {
    const container = containerRef.current;
    const tip = tipRef.current;
    if (!container || !tip) return;
    let current: HTMLElement | null = null;
    const hide = () => { current = null; tip.classList.remove("is-visible"); };
    const show = (element: HTMLElement) => {
      if (!collapsedRef.current && !element.hasAttribute("data-tip-always")) { hide(); return; }
      current = element;
      const label = tip.querySelector<HTMLElement>("[data-part=label]")!;
      const count = tip.querySelector<HTMLElement>("[data-part=count]")!;
      const kbd = tip.querySelector<HTMLElement>("[data-part=kbd]")!;
      label.textContent = element.dataset.tip ?? "";
      count.textContent = element.dataset.count ?? "";
      count.hidden = !element.dataset.count;
      kbd.textContent = element.dataset.kbd ?? "";
      kbd.hidden = !element.dataset.kbd;
      const rect = element.getBoundingClientRect();
      tip.style.left = `${Math.round(rect.right + 10)}px`;
      tip.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
      tip.classList.add("is-visible");
    };
    const itemFrom = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
    const onOver = (event: PointerEvent) => { if (event.pointerType === "touch") return; const item = itemFrom(event.target); if (item && item !== current) show(item); };
    const onOut = (event: PointerEvent) => { const item = itemFrom(event.target); if (item && !item.contains(event.relatedTarget as Node | null)) hide(); };
    const onFocusIn = (event: FocusEvent) => { const item = itemFrom(event.target); if (item && (event.target as HTMLElement).matches(":focus-visible")) show(item); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    container.addEventListener("pointerover", onOver);
    container.addEventListener("pointerout", onOut);
    container.addEventListener("focusin", onFocusIn);
    container.addEventListener("focusout", hide);
    container.addEventListener("scroll", hide, true);
    container.addEventListener("click", hide);
    window.addEventListener("keydown", onKey);
    return () => {
      container.removeEventListener("pointerover", onOver);
      container.removeEventListener("pointerout", onOut);
      container.removeEventListener("focusin", onFocusIn);
      container.removeEventListener("focusout", hide);
      container.removeEventListener("scroll", hide, true);
      container.removeEventListener("click", hide);
      window.removeEventListener("keydown", onKey);
    };
  }, [containerRef]);
  useEffect(() => { tipRef.current?.classList.remove("is-visible"); }, [collapsed]);
  return <div aria-hidden="true" className="portal-sidebar-tip" ref={tipRef}><span data-part="label"/><b data-part="count" hidden/><kbd data-part="kbd" hidden/></div>;
}
