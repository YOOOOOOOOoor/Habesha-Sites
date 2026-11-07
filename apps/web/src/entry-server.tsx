import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { AppProviders } from "@/app/providers/AppProviders";
import { AppRoutes } from "@/app/router/AppRouter";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";

/**
 * Render a public route's React markup. Express supplies validated published data
 * after performing website lookup, publication, and lifecycle checks.
 */
export function render(url: string, websiteData: PublicWebsiteData): string {
  return renderToString(
    <AppProviders>
      <StaticRouter location={url}>
        <AppRoutes websiteData={websiteData} />
      </StaticRouter>
    </AppProviders>,
  );
}
