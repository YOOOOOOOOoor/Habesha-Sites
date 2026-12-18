import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export type CustomerSelectOption = { value: string; label: string };
type Props = { value: string; options: CustomerSelectOption[]; onValueChange: (value: string) => void; ariaLabel: string; name?: string; required?: boolean; disabled?: boolean; autoFocus?: boolean; className?: string; placeholder?: string };

export function CustomerSelect({ value, options, onValueChange, ariaLabel, name, required, disabled = false, autoFocus = false, className = "", placeholder = "Select an option" }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const typeahead = useRef("");
  const typeaheadTimer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(Math.max(0, options.findIndex((option) => option.value === value)));
  const [position, setPosition] = useState<{ top: number; left: number; width: number; maxHeight: number }>();
  const selected = options.find((option) => option.value === value);

  const close = useCallback((restoreFocus = false) => { setOpen(false); if (restoreFocus) requestAnimationFrame(() => trigger.current?.focus()); }, []);
  const measure = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 8;
    const width = Math.min(Math.max(rect.width, 180), window.innerWidth - margin * 2);
    const left = Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin);
    const below = window.innerHeight - rect.bottom - margin;
    const above = rect.top - margin;
    const maxHeight = Math.max(120, Math.min(288, Math.max(below, above)));
    const top = below >= Math.min(240, maxHeight) || below >= above ? rect.bottom + 4 : Math.max(margin, rect.top - maxHeight - 4);
    setPosition({ top, left, width, maxHeight });
  }, []);
  const show = useCallback((index = Math.max(0, options.findIndex((option) => option.value === value))) => {
    setActive(index); measure(); setOpen(true);
  }, [measure, options, value]);

  useEffect(() => {
    if (!open) return;
    measure();
    const dismiss = (event: PointerEvent) => { if (!trigger.current?.contains(event.target as Node) && !popover.current?.contains(event.target as Node)) close(); };
    const reposition = () => measure();
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); close(true); } else if (event.key === "Tab") close(); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); window.removeEventListener("resize", reposition); window.removeEventListener("scroll", reposition, true); };
  }, [close, measure, open]);
  useEffect(() => { if (open) popover.current?.querySelector<HTMLElement>(`#${CSS.escape(`${id}-option-${active}`)}`)?.scrollIntoView({ block: "nearest" }); }, [active, id, open]);
  useEffect(() => () => { if (typeaheadTimer.current !== undefined) window.clearTimeout(typeaheadTimer.current); }, []);
  useEffect(() => { if (autoFocus) trigger.current?.focus(); }, [autoFocus]);

  const choose = (option: CustomerSelectOption) => { onValueChange(option.value); close(true); };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      if (!open) show(event.key === "ArrowUp" ? Math.max(0, options.findIndex((option) => option.value === value)) : Math.max(0, options.findIndex((option) => option.value === value)));
      else if (event.key === "ArrowDown") setActive((index) => Math.min(options.length - 1, index + 1));
      else if (event.key === "ArrowUp") setActive((index) => Math.max(0, index - 1));
      else if (options[active]) choose(options[active]!);
      return;
    }
    if (event.key === "Home" || event.key === "End") { event.preventDefault(); setActive(event.key === "Home" ? 0 : options.length - 1); if (!open) show(event.key === "Home" ? 0 : options.length - 1); return; }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeahead.current += event.key.toLocaleLowerCase();
      if (typeaheadTimer.current !== undefined) window.clearTimeout(typeaheadTimer.current);
      typeaheadTimer.current = window.setTimeout(() => { typeahead.current = ""; }, 700);
      const match = options.findIndex((option) => option.label.toLocaleLowerCase().startsWith(typeahead.current));
      if (match >= 0) { setActive(match); if (open) return; show(match); }
    }
  };

  return <>
    {name && <input aria-hidden="true" className="sr-only" name={name} readOnly required={required} tabIndex={-1} value={value}/>}
    <button aria-activedescendant={open ? `${id}-option-${active}` : undefined} aria-controls={`${id}-listbox`} aria-expanded={open} aria-haspopup="listbox" aria-label={ariaLabel} className={`inline-flex min-h-10 w-full items-center justify-between gap-3 rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 ${className}`} disabled={disabled} onClick={() => open ? close() : show()} onKeyDown={handleKeyDown} ref={trigger} type="button"><span className={selected ? "truncate" : "truncate text-muted-foreground"}>{selected?.label ?? placeholder}</span><ChevronDown aria-hidden="true" className="size-4 shrink-0 opacity-60"/></button>
    {open && position && createPortal(<div className="z-[100] overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-overlay ring-1 ring-black/5" id={`${id}-listbox`} ref={popover} role="listbox" style={{ position: "fixed", top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }} aria-label={ariaLabel}>{options.map((option, index) => <button aria-selected={option.value === value} className={`relative flex min-h-9 w-full items-center rounded-sm py-1.5 pl-8 pr-2 text-left text-sm outline-none transition-colors ${index === active ? "bg-accent text-accent-foreground" : "text-popover-foreground hover:bg-accent/70"}`} id={`${id}-option-${index}`} key={option.value} onMouseEnter={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)} role="option" type="button" value={option.value}>{option.value === value && <Check aria-hidden="true" className="absolute left-2 size-4"/>}<span className="truncate">{option.label}</span></button>)}</div>, document.body)}
  </>;
}
