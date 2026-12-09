import { useEffect, useState } from "react";

function remainingLabel(milliseconds: number) {
  if (milliseconds <= 0) return "Expired";
  const seconds = Math.ceil(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

export function TestPlanStatus({ startedAt, expiresAt, className = "" }: { startedAt: string; expiresAt: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  const isActive = Date.parse(expiresAt) > now;
  useEffect(() => {
    if (Date.parse(expiresAt) <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  const remaining = Date.parse(expiresAt) - now;
  const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(value));
  return <><div className="mb-3 flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">Test Plan</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${isActive ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-muted text-muted-foreground"}`}>{isActive ? "Active" : "Expired"}</span></div><dl aria-label="Test Plan timing" className={`grid gap-3 sm:grid-cols-3 ${className}`}>
    <div><dt className="text-xs font-medium text-muted-foreground">Activated</dt><dd className="mt-1 text-sm font-semibold">{date(startedAt)}</dd></div>
    <div><dt className="text-xs font-medium text-muted-foreground">Expires</dt><dd className="mt-1 text-sm font-semibold">{date(expiresAt)}</dd></div>
    {isActive && <div><dt className="text-xs font-medium text-muted-foreground">Time remaining</dt><dd aria-live="off" className="mt-1 text-sm font-semibold tabular-nums">{remainingLabel(remaining)}</dd></div>}
  </dl>{!isActive && <p className="mt-3 text-sm text-muted-foreground">This Test Plan has ended. Its dates are shown for your records.</p>}</>;
}
