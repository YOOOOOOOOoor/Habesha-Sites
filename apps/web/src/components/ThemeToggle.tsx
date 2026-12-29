import { Moon, Sun } from "lucide-react";
import { applyTheme, useOptionalTheme } from "@/app/providers/ThemeProvider";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const context = useOptionalTheme();
  const theme = context?.theme ?? (typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light");
  const next = theme === "light" ? "dark" : "light";
  const toggle = () => { if(context)context.toggleTheme();else {const value=next;try{localStorage.setItem("habesha-theme",value);}catch{}applyTheme(value);} };
  return <button aria-label={`Switch to ${next} mode`} className={`portal-circle ${className}`} onClick={toggle} title={`Switch to ${next} mode`} type="button">{theme === "light" ? <Moon aria-hidden="true" size={19} strokeWidth={1.8}/> : <Sun aria-hidden="true" size={19} strokeWidth={1.8}/>}<span className="sr-only">{theme === "light" ? "Dark mode" : "Light mode"}</span></button>;
}
