import { useSyncExternalStore } from "react";

/* The moving light behind boards (components/ProximityGlow.tsx) can be turned off. The choice is kept on this device,
   because it is about how fast this device draws. */
const STORAGE_KEY = "habesha-glow";
const listeners = new Set<() => void>();
let current: boolean | undefined;

function readGlow(): boolean {
  if (current === undefined) {
    try { current = localStorage.getItem(STORAGE_KEY) !== "off"; }
    catch { current = true; }
  }
  return current;
}

export function setGlow(on: boolean) {
  current = on;
  try { localStorage.setItem(STORAGE_KEY, on ? "on" : "off"); } catch { /* Preference storage may be unavailable. */ }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) { current = undefined; listener(); } };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
}

/** Whether the light is on. The server always renders it as on; the saved choice is read after hydration. */
export function useGlow(): boolean {
  return useSyncExternalStore(subscribe, readGlow, () => true);
}
