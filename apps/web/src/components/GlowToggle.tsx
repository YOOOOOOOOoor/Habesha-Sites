import { Lightbulb, LightbulbOff } from "lucide-react";
import { setGlow, useGlow } from "@/lib/glowPreference";

/** Turns the moving light behind boards on or off. The slow-page guide points at this button. */
export function GlowToggle({ className = "" }: { className?: string }) {
  const on = useGlow();
  const Icon = on ? Lightbulb : LightbulbOff;
  return <button aria-label="Moving glow" aria-pressed={on} className={`portal-circle ${className}`} data-glow-switch="" onClick={() => setGlow(!on)} title={on ? "Turn off the moving glow" : "Turn on the moving glow"} type="button"><Icon aria-hidden="true" size={19} strokeWidth={1.8}/></button>;
}
