import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

function localDateValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseLocalDate(value: string) {
  if (!value) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year!, month! - 1, day!);
}

export function WebsiteExpirationPicker({ date, time, onDateChange, onTimeChange }: {
  date: string;
  time: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = parseLocalDate(date);
  const [viewMonth, setViewMonth] = useState(() => selected ?? new Date());
  useEffect(() => { if (selected) setViewMonth(selected); }, [date]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [open]);
  const days = useMemo(() => {
    const first = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
    const start = new Date(first.getFullYear(), first.getMonth(), -first.getDay() + 1);
    return Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
  }, [viewMonth]);
  const today = localDateValue(new Date());
  const prettyDate = selected ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(selected) : "Select date";
  return <div className="flex flex-wrap items-end gap-3" ref={rootRef}>
    <div className="relative min-w-52 flex-1">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">Date</span>
      <button aria-expanded={open} aria-haspopup="dialog" aria-label={`Expiration date: ${prettyDate}`} className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg border border-input bg-background px-3 py-2 text-left text-sm font-normal focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setOpen((value) => !value)} type="button"><span>{prettyDate}</span><ChevronDown aria-hidden="true" className="size-4 text-muted-foreground"/></button>
      {open && <div aria-label="Choose expiration date" className="absolute left-0 top-full z-50 mt-2 w-72 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg" role="dialog">
        <div className="mb-2 flex items-center justify-between"><button aria-label="Previous month" className="grid size-8 place-items-center rounded hover:bg-muted" onClick={() => setViewMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))} type="button"><ChevronLeft size={16}/></button><p className="text-sm font-semibold">{new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(viewMonth)}</p><button aria-label="Next month" className="grid size-8 place-items-center rounded hover:bg-muted" onClick={() => setViewMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))} type="button"><ChevronRight size={16}/></button></div>
        <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">{["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => <span className="py-1" key={day}>{day}</span>)}{days.map((day) => { const value = localDateValue(day); const inMonth = day.getMonth() === viewMonth.getMonth(); return <button aria-pressed={value === date} className={`grid size-9 place-items-center rounded-md text-sm ${value === date ? "bg-primary text-primary-foreground" : "hover:bg-muted"} ${inMonth ? "" : "text-muted-foreground/50"}`} disabled={value < today} key={value} onClick={() => { onDateChange(value); setOpen(false); }} type="button">{day.getDate()}</button>; })}</div>
        <div className="mt-2 border-t border-border pt-2 text-right"><button className="rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted" onClick={() => { onDateChange(""); setOpen(false); }} type="button">Clear date</button></div>
      </div>}
    </div>
    <div className="min-w-32 flex-1"><label className="text-xs font-medium text-muted-foreground" htmlFor="website-expiration-time">Time</label><input id="website-expiration-time" aria-label="Expiration time" className="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" disabled={!date} onChange={(event) => onTimeChange(event.target.value)} step="60" type="time" value={time}/></div>
  </div>;
}

export function splitLocalDateTime(value: string | null | undefined) {
  if (!value) return { date: "", time: "23:59" };
  const local = new Date(value);
  return { date: localDateValue(local), time: `${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}` };
}

export function localDateTimeToIso(date: string, time: string): string | null {
  if (!date) return null;
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  const local = new Date(year!, month! - 1, day!, hours!, minutes!, 0, 0);
  if (!Number.isFinite(local.getTime()) || localDateValue(local) !== date || local.getHours() !== hours || local.getMinutes() !== minutes) return null;
  return local.toISOString();
}
