import { useEffect, useId, useRef, useState } from "react";
import type { PersonalWebsiteContentV1 } from "@habesha/contracts";
import type { PortfolioModel } from "./portfolioModel";

type NavMode = { kind: "home" } | { kind: "project" } | { kind: "page"; path: string };

/** The section id a navigation href points at on the home page ("/#work" → "work", "/" → "top"). */
function sectionOf(href: string): string | undefined {
  if (href === "/" || href === "#top" || href === "/#top") return "top";
  const match = /^\/?#([\w-]+)$/u.exec(href);
  return match?.[1];
}
const normalizePath = (value: string) => `/${value.split(/[?#]/u)[0]!.split("/").filter(Boolean).join("/")}`;

/** Which navigation item is current: the section in view on the home page, "work" on a project page. */
function useActiveSection(mode: NavMode, sections: string[]) {
  const [active, setActive] = useState<string>(mode.kind === "project" ? "work" : "top");
  const key = sections.join(",");
  useEffect(() => {
    if (mode.kind !== "home") { setActive(mode.kind === "project" ? "work" : ""); return; }
    if (typeof IntersectionObserver === "undefined") return;
    const targets = sections.map((id) => document.getElementById(id)).filter((element): element is HTMLElement => Boolean(element));
    if (!targets.length) return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
      const order = sections.filter((id) => (visible.get(id) ?? 0) > 0);
      if (order.length) setActive(order[0]!);
    }, { rootMargin: "-30% 0px -55% 0px", threshold: [0, 0.01, 0.25] });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [mode.kind, key]);
  return active;
}

export function PortfolioNav({ model, mode }: { model: PortfolioModel; mode: NavMode }) {
  const { content, navHref, siteBase } = model;
  // Links to sections the owner hid in the editor are left out.
  const items = content.navigation.filter((item) => { const section = sectionOf(item.href); return !section || section === "top" || model.shown(section === "skills" ? "skills" : section); });
  const sections = Array.from(new Set(items.map((item) => sectionOf(item.href)).filter((id): id is string => Boolean(id))));
  const active = useActiveSection(mode, sections);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const sheetId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 48);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); menuButtonRef.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const isCurrent = (href: string) => {
    if (mode.kind === "page") return !sectionOf(href) && normalizePath(href) === normalizePath(mode.path);
    const section = sectionOf(href);
    return Boolean(section) && section === active;
  };
  const homeHref = mode.kind === "home" ? "#top" : siteBase;
  const contactHref = mode.kind === "home" ? "#contact" : navHref("/#contact");
  const initial = content.identity.name.trim().charAt(0).toUpperCase() || "✳";
  return <header className={"ppr-nav" + (scrolled ? " is-scrolled" : "") + (open ? " is-open" : "")}>
    <div className="ppr-nav__bar">
      <a className="ppr-wordmark" href={homeHref}>
        {content.identity.logo?.url
          ? <img className="ppr-wordmark__logo" alt={content.identity.logo.alt ?? content.identity.name} src={model.image(content.identity.logo) ?? content.identity.logo.url} />
          : <span className="ppr-knob ppr-wordmark__mark" aria-hidden="true">{initial}</span>}
        <span>{content.identity.name}</span>
      </a>
      {items.length > 0 && <nav className="ppr-nav__track" aria-label="Main navigation">
        {items.map((item, index) => {
          const current = isCurrent(item.href);
          return <a aria-current={current ? (mode.kind === "page" ? "page" : "true") : undefined} className={current ? "is-active" : undefined} href={navHref(item.href)} key={item.href + index}>{item.label}</a>;
        })}
      </nav>}
      <a className="ppr-raised ppr-nav__cta" href={contactHref}>Let’s talk <span aria-hidden="true">↗</span></a>
      {items.length > 0 && <button aria-controls={sheetId} aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"} className="ppr-knob ppr-nav__menu" ref={menuButtonRef} onClick={() => setOpen((value) => !value)} type="button">
        <span aria-hidden="true" className="ppr-nav__menu-icon" />
      </button>}
    </div>
    {items.length > 0 && <nav aria-label="Mobile navigation" className="ppr-nav__sheet" hidden={!open} id={sheetId}>
      {items.map((item, index) => <a aria-current={isCurrent(item.href) ? "true" : undefined} href={navHref(item.href)} key={item.href + index} onClick={() => setOpen(false)}>{item.label}</a>)}
      <a className="ppr-nav__sheet-cta" href={contactHref} onClick={() => setOpen(false)}>Let’s talk ↗</a>
    </nav>}
  </header>;
}

const socialAbbreviations: Record<string, string> = { linkedin: "in", github: "Gh", dribbble: "Dr", behance: "Bē", instagram: "Ig", twitter: "X", x: "X", facebook: "f", youtube: "Yt", tiktok: "Tk", telegram: "Tg", medium: "M", website: "↗" };
function abbreviation(network: string) {
  const key = network.trim().toLowerCase();
  return socialAbbreviations[key] ?? (network.trim().slice(0, 2) || "↗");
}

/** Social links as small convex knobs; the network name stays available to assistive technology. */
export function SocialKnobs({ social, className = "" }: { social?: PersonalWebsiteContentV1["social"]; className?: string }) {
  const entries = Object.entries(social ?? {}).filter(([, href]) => Boolean(href));
  if (!entries.length) return null;
  return <ul className={"ppr-socials " + className} aria-label="Social links">
    {entries.map(([network, href]) => <li key={network}><a aria-label={network} className="ppr-knob" href={href} rel="noreferrer" target="_blank" title={network}><span aria-hidden="true">{abbreviation(network)}</span></a></li>)}
  </ul>;
}

/** The email address in a recessed field, with a round copy control and a mail link. */
export function CopyEmail({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 2400);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(email); setState("copied"); }
    catch { setState("failed"); }
  };
  return <div className="ppr-field ppr-email">
    <a className="ppr-email__link" href={"mailto:" + email}>{email}</a>
    <button aria-label={"Copy " + email} className="ppr-knob ppr-email__copy" onClick={() => { void copy(); }} type="button"><span aria-hidden="true">⧉</span></button>
    <span aria-live="polite" className="ppr-email__status">{state === "copied" ? "Copied" : state === "failed" ? "Copy unavailable" : ""}</span>
  </div>;
}

export function PortfolioFooter({ model, onHome }: { model: PortfolioModel; onHome: boolean }) {
  return <footer className="ppr-footer">
    <p><span>{model.content.identity.name}</span><span className="ppr-footer__sep" aria-hidden="true">·</span><span>{model.profession}</span></p>
    <SocialKnobs className="ppr-footer__social" social={model.content.social} />
    <a className="ppr-footer__top" href={onHome ? "#top" : model.siteBase + "#top"}>Back to top <span aria-hidden="true" className="ppr-knob">↑</span></a>
  </footer>;
}
