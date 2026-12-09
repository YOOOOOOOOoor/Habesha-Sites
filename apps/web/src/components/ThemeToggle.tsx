import { Moon, Sun } from "lucide-react";
import { applyTheme, useOptionalTheme } from "@/app/providers/ThemeProvider";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const context = useOptionalTheme();
  const theme = context?.theme ?? (typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light");
  const next = theme === "light" ? "dark" : "light";
  const toggle = () => { if(context)context.toggleTheme();else {const value=next;try{localStorage.setItem("habesha-theme",value);}catch{}applyTheme(value);} };
  return <button aria-label={`Switch to ${next} mode`} className={`inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${className}`} onClick={toggle} title={`Switch to ${next} mode`} type="button">{theme === "light" ? <Moon aria-hidden="true" size={17}/> : <Sun aria-hidden="true" size={17}/>}<span className="sr-only">{theme === "light" ? "Dark mode" : "Light mode"}</span></button>;
}
