import type { CSSProperties, MouseEvent } from "react";
import { RestaurantRatingProvider, restaurantAppearanceStyle, useRestaurantRuntime } from "./restaurantShared";
import type { PublicRendererContext } from "../rendererRegistry";
import { createSableStoneKit, sableStoneContrastStyle, sableStoneFontStylesheets } from "./sableStone/sableStoneKit";
import { supperClubPatternUrl } from "./sableStone/pattern";
import { SableStoneHeader } from "./sableStone/SableStoneHeader";
import { SableStoneFooter } from "./sableStone/SableStoneFooter";
import { SableStoneHome } from "./sableStone/SableStoneHome";
import { SableStoneMenu } from "./sableStone/SableStoneMenu";
import { SableStoneDish } from "./sableStone/SableStoneDish";
import { SableStoneAbout, SableStoneContact, SableStoneGallery, SableStoneTeam } from "./sableStone/SableStonePages";
import "./restaurant.css";
import "./sableStone/sableStone.css";

/** Sable & Stone ("Supper Club"). This file stays the entry point and router; the views live in ./sableStone. */
export function LuxuryRestaurantRenderer({ context }: { context: PublicRendererContext }) {
  const runtime = useRestaurantRuntime(context);
  const kit = createSableStoneKit(runtime);
  const { content, path } = runtime;
  const normalized = path.replace(/\/$/u, "") || "/";
  const page = content.pages.find((entry) => (entry.path.replace(/\/$/u, "") || "/") === normalized);
  const isHome = normalized === "/";

  let body;
  if (normalized === "/menu") body = <SableStoneMenu kit={kit} />;
  else if (normalized.startsWith("/menu/")) body = <SableStoneDish kit={kit} />;
  else if (normalized === "/about") body = <SableStoneAbout kit={kit} page={page} />;
  else if (normalized === "/gallery") body = <SableStoneGallery kit={kit} page={page} />;
  else if (normalized === "/team") body = <SableStoneTeam kit={kit} page={page} />;
  else if (normalized === "/contact") body = <SableStoneContact kit={kit} page={page} />;
  else body = <SableStoneHome kit={kit} />;

  const skipToContent = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = event.currentTarget.ownerDocument.getElementById("main-content");
    if (!target) return;
    event.preventDefault();
    target.setAttribute("tabindex", "-1");
    target.focus();
  };
  const style = { ...restaurantAppearanceStyle(content), ...sableStoneContrastStyle(content), "--ss-pattern": supperClubPatternUrl } as CSSProperties;

  return <RestaurantRatingProvider runtime={runtime} fetchRatings={!kit.isPreview}>
    <div className={`restaurant-shell restaurant-luxury ss-site${isHome ? " ss-site--home" : ""}`} style={style} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined}>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      {sableStoneFontStylesheets(content).map((href) => <link key={href} rel="stylesheet" href={href} />)}
      <a className="ss-skip-link" href="#main-content" onClick={skipToContent}>{kit.text("a11y.skip", "Skip to content")}</a>
      <SableStoneHeader kit={kit} variant={isHome ? "home" : "inner"} />
      {page?.image && <div className="restaurant-page-image-wrap">{kit.image(page.image.url, { className: "restaurant-page-image", alt: page.image.alt })}</div>}
      {body}
      <SableStoneFooter kit={kit} />
    </div>
  </RestaurantRatingProvider>;
}
