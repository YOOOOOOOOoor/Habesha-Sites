import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { AppProviders } from "@/app/providers/AppProviders";
import { AppRouter } from "@/app/router/AppRouter";
import "@/styles/global.css";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("The application root element was not found.");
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
  return JSON.parse(serializedData) as PublicWebsiteData;
}
