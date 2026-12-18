import type { CSSProperties } from "react";
import type { PublicRendererContext } from "../rendererRegistry";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { colorVariables } from "@/features/websites/ColorCombinationsPanel";
import { PortfolioFooter, PortfolioNav } from "./portfolio/PortfolioChrome";
import { PortfolioHome } from "./portfolio/PortfolioHome";
import { PortfolioProjectPage } from "./portfolio/PortfolioProjectPage";
import { createPortfolioModel } from "./portfolio/portfolioModel";
import "./personalTemplates.css";
import "./portfolio/personalPortfolio.css";

/** Relative luminance contrast between two hex colours; undefined when either is not a hex colour. */
function contrast(a?: string, b?: string): number | undefined {
  const luminance = (hex?: string) => {
    const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(hex?.trim() ?? "");
    if (!match) return undefined;
    const full = match[1]!.length === 3 ? match[1]!.split("").map((c) => c + c).join("") : match[1]!;
    const [r, g, bl] = [0, 2, 4].map((i) => { const c = parseInt(full.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const la = luminance(a); const lb = luminance(b);
  if (la === undefined || lb === undefined) return undefined;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The warm accent carries text (actions, active labels), so it must stay readable on the slab: palettes whose
 * primary is a deep hue use their brighter accent instead. The other colour lights the small status LEDs only when
 * it shows up on the background; otherwise the stylesheet's signal blue stays.
 */
function graphiteAccents(palette: { primary?: string; accent?: string; background?: string }): Record<string, string> {
  const primaryContrast = contrast(palette.primary, palette.background) ?? 0;
  const accentContrast = contrast(palette.accent, palette.background) ?? 0;
  const useAccent = primaryContrast < 4.5 && accentContrast > primaryContrast && palette.accent;
  const text = useAccent ? palette.accent! : palette.primary ?? palette.accent;
  const other = useAccent ? palette.primary : palette.accent;
  const otherContrast = useAccent ? primaryContrast : accentContrast;
  const styles: Record<string, string> = {};
  if (text) { styles["--pp-accent"] = text; styles["--pp-accent-soft"] = `color-mix(in srgb, ${text} 12%, transparent)`; }
  if (other && other.toLowerCase() !== text?.toLowerCase() && otherContrast >= 3) styles["--ppr-signal"] = other;
  return styles;
}

/**
 * The Portfolio — "Graphite Relief": a dark soft-edge (neumorphic) portfolio carved into one graphite surface.
 * Renders the home page, custom pages (`context.personalPage`) and project detail pages (`context.personalProject`).
 */
export function PersonalPortfolioRenderer({ context }: { context: PublicRendererContext }) {
  const model = createPortfolioModel(context);
  const { content, person } = model;
  const appearance = person?.appearance?.palette;
  const paletteStyle = appearance ? { ...colorVariables(appearance, "--pp"), ...graphiteAccents(appearance) } as CSSProperties : undefined;
  const rootProps = {
    className: "personal-portfolio public-marketing ppr",
    style: paletteStyle,
    "data-template-renderer": "personal-portfolio",
    "data-disable-animations": content.settings?.disableAnimations ? "true" : undefined,
  } as const;

  const customPage = context.personalPage && context.personalPage.path !== "/" ? context.personalPage : undefined;
  if (customPage) {
    return <main {...rootProps} data-personal-page={customPage.path}>
      <PortfolioNav mode={{ kind: "page", path: customPage.path }} model={model} />
      <PublicEntranceReveal className="ppr-reveal"><article className="ppr-custom-page">
        <p className="ppr-kicker">{person?.profession ?? content.identity.tagline ?? "Selected writing"}</p>
        <h1 className="ppr-display ppr-custom-page__title">{customPage.title}</h1>
        {customPage.image?.url && <figure className="ppr-custom-page__figure"><div className="ppr-well"><img alt={customPage.image.alt ?? ""} onError={(event) => { event.currentTarget.style.display = "none"; }} src={model.image(customPage.image)} /></div>{customPage.image.caption && <figcaption className="ppr-caption">{customPage.image.caption}</figcaption>}</figure>}
        <div className="ppr-custom-page__body">{customPage.content || "This page is ready for your story."}</div>
      </article></PublicEntranceReveal>
      <PortfolioFooter model={model} onHome={false} />
    </main>;
  }

  if (context.personalProject) {
    return <main {...rootProps} data-personal-page={"/projects/" + context.personalProject.project.id} data-portfolio-project={context.personalProject.project.id}>
      <PortfolioNav mode={{ kind: "project" }} model={model} />
      <PortfolioProjectPage key={context.personalProject.project.id} model={model} selection={context.personalProject} />
      <PortfolioFooter model={model} onHome={false} />
    </main>;
  }

  return <main {...rootProps}>
    <PortfolioNav mode={{ kind: "home" }} model={model} />
    <PortfolioHome model={model} />
    <PortfolioFooter model={model} onHome />
  </main>;
}
