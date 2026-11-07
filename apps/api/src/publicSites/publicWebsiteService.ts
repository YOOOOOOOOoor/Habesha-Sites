import type { PublicWebsiteData } from "@habesha/contracts";
import { ApiError } from "../errors/apiError.js";

export type PublicWebsiteResolution =
  | { state: "published"; data: unknown }
  | { state: "not-found" | "unpublished" | "suspended" | "expired" };

export interface PublicWebsiteService {
  resolveBySlug(slug: string): Promise<PublicWebsiteResolution>;
}

export interface PublicWebsiteRenderer {
  render(url: string, websiteData: PublicWebsiteData): Promise<string> | string;
}

export const unavailablePublicWebsiteService: PublicWebsiteService = {
  async resolveBySlug() {
    throw new ApiError(
      503,
      "PUBLIC_WEBSITE_SOURCE_UNAVAILABLE",
      "The public website data source has not been configured.",
    );
  },
};
