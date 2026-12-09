import type { GeneratedTemplateDesignControls } from "@habesha/contracts";

/** Existing validated color palettes shared with generated-template appearance controls. */
export const TEMPLATE_PALETTE_PRESETS: ReadonlyArray<{ id: string; name: string; palette: GeneratedTemplateDesignControls["palette"] }> = [
  { id: "forest-cream", name: "Forest & Cream", palette: { primary: "#234638", secondary: "#79532f", background: "#f7f5ec", surface: "#ffffff", text: "#1d2922", mutedText: "#4e594f", accent: "#8c602f", border: "#d8ddd4" } },
  { id: "espresso-gold", name: "Espresso & Gold", palette: { primary: "#422a1d", secondary: "#79552c", background: "#fbf7f0", surface: "#ffffff", text: "#211a16", mutedText: "#574a41", accent: "#916a2f", border: "#d9cfc0" } },
  { id: "terracotta-sand", name: "Terracotta & Sand", palette: { primary: "#7e3827", secondary: "#674530", background: "#faf1e7", surface: "#fffdfb", text: "#2a211c", mutedText: "#59483b", accent: "#a3462e", border: "#dccabd" } },
  { id: "modern-monochrome", name: "Modern Monochrome", palette: { primary: "#252525", secondary: "#444444", background: "#f5f5f5", surface: "#ffffff", text: "#171717", mutedText: "#4a4a4a", accent: "#5a5a5a", border: "#d5d5d5" } },
  { id: "olive-ivory", name: "Olive & Warm Ivory", palette: { primary: "#45492b", secondary: "#5a5035", background: "#f4f0e3", surface: "#fffef9", text: "#24251d", mutedText: "#514f42", accent: "#667038", border: "#d7d1bd" } },
  { id: "burgundy-ivory", name: "Classic Burgundy", palette: { primary: "#67212d", secondary: "#60403a", background: "#f7f0eb", surface: "#ffffff", text: "#271b1c", mutedText: "#594748", accent: "#7e2c37", border: "#ddcfca" } },
];
