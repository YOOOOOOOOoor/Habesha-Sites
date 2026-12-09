import { createContext, useCallback, useContext, useEffect, useState, type PropsWithChildren } from "react";

type Theme = "light" | "dark";
type ThemeContextValue = { theme: Theme; toggleTheme: () => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "habesha-theme";

function readTheme(): Theme {
  try { return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light"; }
  catch { return "light"; }
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function ThemeProvider({ children }: PropsWithChildren) {
  // Keep the first server and browser render identical. The saved preference
  // is read after hydration, then applied without changing the persistence
  // behavior or introducing a hydration mismatch.
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const saved = readTheme();
    setTheme(saved);
    applyTheme(saved);
  }, []);
  // Keep the document theme in sync whenever the toggle changes React state.
  // The initial saved preference is still read only after hydration so the
  // server and browser produce identical markup.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  const toggleTheme = useCallback(() => setTheme((current) => {
    const next = current === "light" ? "dark" : "light";
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* Preference storage may be unavailable. */ }
    return next;
  }), []);
  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider.");
  return context;
}

export function useOptionalTheme() { return useContext(ThemeContext); }
