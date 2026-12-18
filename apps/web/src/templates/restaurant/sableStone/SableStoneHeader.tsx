import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { SiteLink, type SableStoneKit } from "./sableStoneKit";

function BrandMark({ kit }: { kit: SableStoneKit }) {
  const logo = kit.content.identity.logo;
  return <span className="ss-brand-mark" aria-hidden="true">{logo ? <img alt="" src={kit.runtime.imageUrl(logo.url)} /> : "✳"}</span>;
}

function Brand({ kit, onNavigate }: { kit: SableStoneKit; onNavigate?: () => void }) {
  return <SiteLink kit={kit} to="/" className="ss-brand" onNavigate={onNavigate}>
    <BrandMark kit={kit} />
    <span className="ss-brand-text"><span className="ss-brand-name">{kit.content.identity.name}</span><small>{kit.copy?.brandDescriptor ?? "Dining Room"}</small></span>
  </SiteLink>;
}

function currentState(kit: SableStoneKit, to: string): "page" | "true" | undefined {
  if (kit.path.replace(/\/$/u, "") === to.replace(/\/$/u, "")) return "page";
  return to !== "/" && kit.path.startsWith(`${to.replace(/\/$/u, "")}/`) ? "true" : undefined;
}

const focusableSelector = "a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])";

export function SableStoneHeader({ kit, variant }: { kit: SableStoneKit; variant: "home" | "inner" }) {
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const overlayId = useId();
  const { contact } = kit.content;

  // The renderer can live inside an editor iframe, so listen on the window that owns the header.
  useEffect(() => {
    const view = headerRef.current?.ownerDocument.defaultView;
    if (!view) return;
    // Hysteresis keeps the bar from flickering around the threshold.
    const update = () => setCompact((previous) => previous ? view.scrollY > 16 : view.scrollY > 48);
    update();
    view.addEventListener("scroll", update, { passive: true });
    return () => view.removeEventListener("scroll", update);
  }, []);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) toggleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const documentRef = headerRef.current?.ownerDocument;
    const view = documentRef?.defaultView;
    if (!documentRef || !view) return;
    const previousOverflow = documentRef.body.style.overflow;
    documentRef.body.style.overflow = "hidden";
    overlayRef.current?.querySelector<HTMLElement>(focusableSelector)?.focus();
    const desktop = view.matchMedia("(min-width: 900px)");
    const onChange = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", onChange);
    return () => { documentRef.body.style.overflow = previousOverflow; desktop.removeEventListener("change", onChange); };
  }, [open]);

  const trapFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key !== "Tab" || !overlayRef.current) return;
    const items = [...overlayRef.current.querySelectorAll<HTMLElement>(focusableSelector)];
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = overlayRef.current.ownerDocument.activeElement;
    if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  };

  const action = kit.headerAction;
  return <header ref={headerRef} className={`ss-header ss-header--${variant}${compact ? " is-compact" : ""}`}>
    <div className="ss-header-bar">
      <div className="ss-wrap ss-header-inner">
        <Brand kit={kit} />
        <nav className="ss-nav" aria-label="Main navigation">
          {kit.pages.map((item) => <SiteLink key={item.path} kit={kit} to={item.path} aria-current={currentState(kit, item.path)}>{item.label}</SiteLink>)}
        </nav>
        <SiteLink kit={kit} to={action.href} className="ss-pill ss-header-action">{action.label}</SiteLink>
        <button ref={toggleRef} type="button" className="ss-menu-toggle" aria-expanded={open} aria-controls={overlayId} onClick={() => setOpen(true)}>
          <span aria-hidden="true" className="ss-menu-toggle-icon"><i /><i /></span>Menu
        </button>
      </div>
    </div>
    {variant === "inner" && <div className="ss-gingham ss-gingham--header" aria-hidden="true" />}
    {open && <div ref={overlayRef} id={overlayId} className="ss-overlay ss-patterned" role="dialog" aria-modal="true" aria-label="Site menu" onKeyDown={trapFocus}>
      <div className="ss-overlay-top">
        <Brand kit={kit} onNavigate={() => close(false)} />
        <button type="button" className="ss-menu-close" onClick={() => close()}>Close<span aria-hidden="true"> ✕</span></button>
      </div>
      <nav className="ss-overlay-nav" aria-label="Mobile navigation">
        <SiteLink kit={kit} to="/" aria-current={currentState(kit, "/")} onNavigate={() => close(false)}>{kit.text("nav.home", "Home")}</SiteLink>
        {kit.pages.map((item) => <SiteLink key={item.path} kit={kit} to={item.path} aria-current={currentState(kit, item.path)} onNavigate={() => close(false)}>{item.label}</SiteLink>)}
      </nav>
      <div className="ss-overlay-foot">
        <SiteLink kit={kit} to={action.href} className="ss-pill ss-pill--cream" onNavigate={() => close(false)}>{action.label}</SiteLink>
        {contact?.phone && <a href={`tel:${contact.phone.replace(/\s+/gu, "")}`}>{contact.phone}</a>}
        {contact?.address && <p>{contact.address}</p>}
      </div>
    </div>}
  </header>;
}
