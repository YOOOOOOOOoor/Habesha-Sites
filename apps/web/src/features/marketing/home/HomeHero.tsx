import type { CSSProperties } from "react";
import { ArrowRight, Check, CircleCheck, Lock } from "lucide-react";
import type { HomepageTemplateRef, ResolvedHomepageContent } from "@habesha/contracts";
import { publicGalleryTemplates } from "@/templates/templatePreviewCatalog";
import { templateScreenshot, templatesWithScreenshot, type TemplateScreenshot } from "./homeAssets";
import { Accented, HomeImage, HomeLink, Icon, siteAddressFor } from "./homeUi";

const vars = (values: Record<string, string | number>) => values as CSSProperties;
const DEFAULT_SHOWCASE = { back: "restaurant-heritage", front: "cafe-heritage", phone: "cafe-heritage" } as const;

export type ResolvedTemplateFrame = { templateId: string; screenshot: TemplateScreenshot; ref: HomepageTemplateRef; name: string };
/**
 * The template a screenshot frame shows: the chosen one when it is publicly visible and has the needed
 * screenshot, otherwise the frame's default, otherwise any visible template with a screenshot.
 * Until visibility is known (`visibleIds` undefined) nothing is shown, so a hidden template never appears.
 */
export function resolveTemplateFrame(ref: HomepageTemplateRef, kind: "desktop" | "mobile", fallbackId: string, visibleIds: ReadonlySet<string> | undefined): ResolvedTemplateFrame | undefined {
  if (!visibleIds) return undefined;
  for (const templateId of [ref.templateId, fallbackId, ...templatesWithScreenshot(kind)]) {
    const screenshot = templateScreenshot(templateId, kind);
    if (screenshot && visibleIds.has(templateId)) {
      const name = publicGalleryTemplates.find((template) => template.id === templateId)?.displayName ?? templateId;
      return { templateId, screenshot, ref: templateId === ref.templateId ? ref : { templateId, alt: "", decorative: true }, name };
    }
  }
  return undefined;
}

/** A screenshot that pans down the page and back. Decorative unless the frame has alt text. */
export function FrameShot({ frame, lazy = false }: { frame?: ResolvedTemplateFrame; lazy?: boolean }) {
  if (!frame) return null;
  const { screenshot, ref } = frame;
  return <img alt={ref.decorative ? "" : ref.alt} decoding="async" height={screenshot.height} loading={lazy ? "lazy" : undefined} src={screenshot.src} width={screenshot.width} />;
}

export function HomeHero({ hero, demoSlug, visibleIds, isShown }: { hero: ResolvedHomepageContent["hero"]; demoSlug: string; visibleIds?: ReadonlySet<string>; isShown: (destination: string) => boolean }) {
  const back = resolveTemplateFrame(hero.showcase.back, "desktop", DEFAULT_SHOWCASE.back, visibleIds);
  const front = resolveTemplateFrame(hero.showcase.front, "desktop", DEFAULT_SHOWCASE.front, visibleIds);
  const phone = resolveTemplateFrame(hero.showcase.phone, "mobile", DEFAULT_SHOWCASE.phone, visibleIds);
  const hidden = (frame?: ResolvedTemplateFrame) => !frame || frame.ref.decorative ? true : undefined;
  return <section aria-labelledby="hero-title" className="lp-hero" data-home-hero id="top" tabIndex={-1}>
    <div className="lp-wrap lp-hero-grid">
      <div className="lp-hero-copy" data-home-hero-copy>
        <span className="lp-kicker">{hero.kicker}</span>
        <h1 className="lp-h-xl" id="hero-title" style={{ marginTop: 22 }}><Accented accent={hero.headingAccent} text={hero.heading} /></h1>
        <p className="lp-lead">{hero.description}</p>
        <div className="lp-hero-cta">
          {isShown(hero.primaryDestination) && <HomeLink className="lp-btn lp-btn-ink lp-btn-lg" destination={hero.primaryDestination}>{hero.primaryLabel}<Icon className="lp-i-arrow" icon={ArrowRight} /></HomeLink>}
          {isShown(hero.secondaryDestination) && <HomeLink className="lp-btn lp-btn-cream lp-btn-lg" destination={hero.secondaryDestination}>{hero.secondaryLabel}</HomeLink>}
        </div>
        {hero.facts.length > 0 && <ul className="lp-hero-facts">{hero.facts.map((fact) => <li key={fact}><Icon icon={CircleCheck} />{fact}</li>)}</ul>}
      </div>

      <div className={`lp-showcase${hero.menuCard.visible ? "" : " lp-no-menu-card"}`}>
        <div aria-hidden="true" className="lp-layer lp-ring" style={vars({ "--d": 0.15 })} />
        <div aria-hidden="true" className="lp-layer lp-ring-line" style={vars({ "--d": 0.25 })} />
        <div aria-hidden={hidden(back)} className="lp-layer lp-l-back" style={vars({ "--d": 0.35, top: 0, right: "-4%", width: "62%" })}><div className="lp-floaty" style={vars({ "--rot": "5deg", "--dur": "11s" })}>
          <div className="lp-bf lp-dark-bar"><div aria-hidden="true" className="lp-bf-bar"><i /><i /><i /><span className="lp-bf-url"><Icon icon={Lock} />{back ? siteAddressFor(back.name) : ""}</span></div><div className="lp-bf-screen lp-pan" style={vars({ "--pan": "30s", "--pan-to": "-55%" })}><FrameShot frame={back} /></div></div>
        </div></div>
        <div aria-hidden={hidden(front)} className="lp-layer lp-l-front" style={vars({ "--d": 0.6, top: "17%", left: "3%", width: "80%" })}><div className="lp-floaty" style={vars({ "--rot": "-1.5deg", "--dur": "9s", "--delay": "-3s" })}>
          <div className="lp-bf"><div aria-hidden="true" className="lp-bf-bar"><i /><i /><i /><span className="lp-bf-url"><Icon icon={Lock} />{front ? siteAddressFor(front.name) : ""}</span></div><div className="lp-bf-screen lp-pan" style={vars({ "--pan": "26s", "--pan-to": "-60%" })}><FrameShot frame={front} /></div></div>
        </div></div>
        <div aria-hidden={hidden(phone)} className="lp-layer lp-l-phone" style={vars({ "--d": 1, right: "1%", bottom: "-2%", width: "27%" })}><div className="lp-floaty" style={vars({ "--rot": "4deg", "--dur": "8s", "--delay": "-1s" })}>
          <div className="lp-phone"><div className="lp-phone-screen lp-pan" style={vars({ "--pan": "22s", "--pan-to": "-48%" })}><FrameShot frame={phone} /></div></div>
        </div></div>
        {hero.menuCard.visible && <div aria-hidden="true" className="lp-layer lp-l-menu" style={vars({ "--d": 1.35, top: "6%", left: "-7%", width: "236px" })}><div className="lp-floaty" style={vars({ "--rot": "-3deg", "--dur": "7s", "--delay": "-2s" })}>
          <div className="lp-float-card"><div className="lp-fc-row"><HomeImage eager image={{ ...hero.menuCard.image, decorative: true }} /><div><div className="lp-fc-sub">{hero.menuCard.label}</div><div className="lp-fc-title">{hero.menuCard.title}</div></div></div></div>
        </div></div>}
        <div aria-hidden="true" className="lp-layer lp-l-ready lp-fc-hide-sm" style={vars({ "--d": 1.2, bottom: "6%", left: "-4%", width: "258px" })}><div className="lp-floaty" style={vars({ "--rot": "2deg", "--dur": "10s", "--delay": "-5s" })}>
          <div className="lp-float-card"><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="lp-fc-title">Ready to publish</span><span className="lp-fc-badge">Draft saved</span></div><div className="lp-fc-sub" style={{ marginTop: 4 }}>Checked on desktop and mobile</div><div className="lp-fc-actions"><span>Preview</span><span className="lp-primary">Publish</span></div></div>
        </div></div>
        <div aria-hidden="true" className="lp-layer lp-l-pill" style={vars({ "--d": 1.5, top: "-3%", left: "44%" })}><div className="lp-floaty" style={vars({ "--dur": "6s", "--delay": "-1.5s" })}>
          <span className="lp-pill-live"><b><Icon icon={Check} /></b>Published · /site/{demoSlug}</span>
        </div></div>
      </div>
    </div>
  </section>;
}
