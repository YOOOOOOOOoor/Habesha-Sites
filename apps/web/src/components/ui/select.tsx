import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export type SelectOption = { value: string; label: string; disabled?: boolean };

type BaseSelectProps = {
  value: string;
  options: SelectOption[];
  onValueChange: (value: string) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
};

export function BaseSelect({ value, options, onValueChange, ariaLabel, disabled = false, className = "" }: BaseSelectProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef("");
  const typeaheadTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<CSSProperties>();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const listId = `${id}-options`;
  const activeId = activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined;

  const moveActive = (start: number, direction: 1 | -1) => {
    if (!options.length) return;
    for (let step = 1; step <= options.length; step += 1) {
      const index = (start + direction * step + options.length) % options.length;
      if (!options[index]?.disabled) { setActiveIndex(index); return; }
    }
  };

  const openMenu = (initialIndex = selectedIndex >= 0 ? selectedIndex : options.findIndex((option) => !option.disabled)) => {
    setPosition(undefined);
    setActiveIndex(initialIndex);
    setOpen(true);
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onValueChange(option.value);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const enabledIndices = options.reduce<number[]>((indices, option, index) => { if (!option.disabled) indices.push(index); return indices; }, []);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openMenu(event.key === "ArrowDown" ? (selectedIndex >= 0 ? selectedIndex : enabledIndices[0] ?? -1) : (selectedIndex >= 0 ? selectedIndex : enabledIndices[enabledIndices.length - 1] ?? -1));
      else moveActive(activeIndex, event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && open) {
      event.preventDefault();
      choose(activeIndex);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (!open) return;
      event.preventDefault();
      const index = event.key === "Home" ? enabledIndices[0] ?? -1 : enabledIndices[enabledIndices.length - 1] ?? -1;
      setActiveIndex(index);
      return;
    }
    if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); return; }
    if (event.key === "Tab" && open) { setOpen(false); return; }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeaheadRef.current += event.key.toLocaleLowerCase();
      if (typeaheadTimerRef.current) clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = setTimeout(() => { typeaheadRef.current = ""; }, 500);
      const start = open ? activeIndex : selectedIndex;
      const match = options.findIndex((option, index) => index !== start && !option.disabled && option.label.toLocaleLowerCase().startsWith(typeaheadRef.current));
      if (match >= 0) {
        setActiveIndex(match);
        if (!open) { onValueChange(options[match]!.value); }
      }
    }
  };

  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const margin = 8;
      const maxHeight = Math.min(288, window.innerHeight - margin * 2);
      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      const placeAbove = below < Math.min(180, options.length * 36) && above > below;
      const height = Math.min(maxHeight, Math.max(72, options.length * 36 + 8), placeAbove ? above : below);
      const width = Math.min(rect.width, window.innerWidth - margin * 2);
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      setPosition({ position: "fixed", zIndex: 10000, left, width, maxHeight, ...(placeAbove ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }), height });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    const onPointerDown = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !popupRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(activeId ?? "")?.scrollIntoView({ block: "nearest" });
  }, [activeId, activeIndex]);

  useEffect(() => () => { if (typeaheadTimerRef.current) clearTimeout(typeaheadTimerRef.current); }, []);

  return <>
    <button role="combobox" aria-activedescendant={open ? activeId : undefined} aria-label={ariaLabel} aria-controls={listId} aria-expanded={open} aria-haspopup="listbox" className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 py-2 text-left text-sm text-foreground shadow-sm outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 ${className}`} disabled={disabled} onClick={() => open ? setOpen(false) : openMenu()} onKeyDown={handleKeyDown} ref={triggerRef} type="button">
      <span className="min-w-0 truncate">{selected?.label ?? "Select an option"}</span><ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
    {open && position && typeof document !== "undefined" && createPortal(<div ref={popupRef} style={position}>
      <div className="max-h-full overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg" id={listId} role="listbox" aria-label={ariaLabel}>
        {options.map((option, index) => <div aria-selected={option.value === value} className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none ${option.disabled ? "cursor-not-allowed opacity-45" : ""} ${index === activeIndex ? "bg-accent text-accent-foreground" : ""}`} id={`${id}-option-${index}`} key={`${option.value}-${index}`} onClick={() => choose(index)} onMouseEnter={() => !option.disabled && setActiveIndex(index)} role="option" aria-disabled={option.disabled || undefined}>
          <Check aria-hidden="true" className={`size-4 shrink-0 ${option.value === value ? "opacity-100" : "opacity-0"}`} /><span className="min-w-0 truncate">{option.label}</span>
        </div>)}
      </div>
    </div>, document.body)}
  </>;
}
