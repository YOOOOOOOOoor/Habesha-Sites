import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Search, type LucideIcon } from "lucide-react";
import { useNavigate } from "react-router";

export type PortalSearchItem = { label: string; section: string; to: string; icon: LucideIcon };

/** Pages whose name or section contains every typed word, in navigation order. */
export function filterPortalPages<T extends Pick<PortalSearchItem, "label" | "section">>(items: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return items.filter((item) => words.every((word) => `${item.label} ${item.section}`.toLowerCase().includes(word)));
}

/** Header search: finds a page of the portal by name. Opens with the button or Ctrl/Cmd + K. */
export function PortalPageSearch({ items, label = "Find a page" }: { items: readonly PortalSearchItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.defaultPrevented) return;
      if (!open && document.querySelector("[aria-modal=true], dialog[open]")) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const close = () => { setOpen(false); triggerRef.current?.focus(); };
  return <>
    <button aria-haspopup="dialog" aria-label={label} className="portal-search" onClick={() => setOpen(true)} ref={triggerRef} type="button"><Search aria-hidden="true" size={18} strokeWidth={1.8}/><span aria-hidden="true">{label}</span><kbd aria-hidden="true">Ctrl K</kbd></button>
    {open && createPortal(<PortalPalette items={items} label={label} onClose={close} onLeave={() => setOpen(false)}/>, document.body)}
  </>;
}

function PortalPalette({ items, label, onClose, onLeave }: { items: readonly PortalSearchItem[]; label: string; onClose: () => void; onLeave: () => void }) {
  const navigate = useNavigate();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const results = filterPortalPages(items, query);
  const current = Math.min(index, results.length - 1);
  useEffect(() => {
    inputRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);
  useEffect(() => { listRef.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [current, query]);
  const go = (item: PortalSearchItem | undefined) => { if (!item) return; onLeave(); navigate(item.to); };
  return <div className="portal-palette" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div aria-label={label} aria-modal="true" className="portal-palette-box" onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
      else if (event.key === "Tab") event.preventDefault();
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (results.length) setIndex((current + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length); }
      else if (event.key === "Enter") { event.preventDefault(); go(results[current]); }
    }} role="dialog">
      <div className="portal-palette-field"><Search aria-hidden="true" size={18}/><input aria-activedescendant={results.length ? `${listId}-${current}` : undefined} aria-autocomplete="list" aria-controls={listId} aria-expanded="true" aria-label={label} autoComplete="off" onChange={(event) => { setQuery(event.target.value); setIndex(0); }} placeholder={label} ref={inputRef} role="combobox" type="text" value={query}/></div>
      <ul className="portal-palette-list" id={listId} ref={listRef} role="listbox" aria-label="Pages">{results.map((item, position) => <li aria-selected={position === current} className="portal-palette-item" id={`${listId}-${position}`} key={item.to} onClick={() => go(item)} onMouseMove={() => setIndex(position)} role="option">
        <span aria-hidden="true" className="symbol"><item.icon size={18} strokeWidth={1.8}/></span><span className="min-w-0">{item.label}<small>{item.section}</small></span><ArrowRight aria-hidden="true" size={16}/>
      </li>)}</ul>
      {!results.length && <p className="px-6 pb-6 pt-2 text-sm text-muted-foreground" role="status">No page matches “{query.trim()}”.</p>}
    </div>
  </div>;
}
