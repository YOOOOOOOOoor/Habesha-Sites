import { StrictMode } from "react";
import "@vitejs/plugin-react/preamble";
import { createRoot, hydrateRoot } from "react-dom/client";
import { inject } from "@vercel/analytics";
import { AppProviders } from "@/app/providers/AppProviders";
import { AppRouter } from "@/app/router/AppRouter";
import "@/styles/global.css";
import "@/styles/nightGlass.css";
import "@/styles/proximityGlow.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "@/templates/cafe/cafe.css";
import "@/styles/publicEntranceReveal.css";
import { revealWhenPublicStylesReady } from "@/publicSiteStyleReadiness";
import { PublicWebsiteDataSchema } from "@habesha/contracts";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";

// Initialize Vercel Web Analytics
inject();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("The application root element was not found.");
}

if (rootElement.dataset.publicSiteLoading === "true") {
  const loader = document.getElementById("public-site-loader");
  revealWhenPublicStylesReady({
    stylesheets: Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href$=".css"]')),
    isReady: () => {
      const styles = getComputedStyle(document.documentElement);
      return styles.getPropertyValue("--habesha-global-css-ready").trim() === "1"
        && styles.getPropertyValue("--habesha-cafe-css-ready").trim() === "1";
    },
    reveal: () => {
      const fontStylesheet = document.getElementById("public-site-font-stylesheet") as HTMLLinkElement | null;
      if (fontStylesheet) fontStylesheet.media = "all";
      document.body.classList.remove("public-site-loading");
      delete rootElement.dataset.publicSiteLoading;
      loader?.remove();
    },
  });
}

const app = (
  <StrictMode>
    <AppProviders>
      <AppRouter websiteData={readSsrWebsiteData(rootElement)} />
    </AppProviders>
  </StrictMode>
);

if (rootElement.dataset.ssr === "true") {
  hydrateRoot(rootElement, app);
} else {
  createRoot(rootElement).render(app);
}

function readSsrWebsiteData(root: HTMLElement): PublicWebsiteData | undefined {
  if (root.dataset.ssr !== "true") return undefined;
  const serializedData = root.dataset.website;
  if (!serializedData) throw new Error("SSR website data was missing from the rendered page.");
  return PublicWebsiteDataSchema.parse(JSON.parse(serializedData)) as PublicWebsiteData;
}
