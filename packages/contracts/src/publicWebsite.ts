import { z } from "zod";

export const WebsiteSlugSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const PublicWebsiteSlugParamsSchema = z.object({
  slug: WebsiteSlugSchema,
});

const HttpUrlSchema = z.url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "http:" || protocol === "https:";
}, "URL must use HTTP or HTTPS.");

export const PublicWebsiteDataSchema = z.object({
  slug: WebsiteSlugSchema,
  businessName: z.string().trim().min(1).max(200),
  description: z.string().min(1).max(5000),
  seo: z.object({
    title: z.string().trim().min(1).max(300),
    description: z.string().trim().min(1).max(1000),
    canonicalUrl: HttpUrlSchema.optional(),
    openGraphImageUrl: HttpUrlSchema.optional(),
  }),
});

export const PublicWebsiteContentQuerySchema = z.object({
  locale: z.string().trim().min(2).max(35).optional(),
});

export type PublicWebsiteData = z.infer<typeof PublicWebsiteDataSchema>;

export function parsePublicWebsiteData(value: unknown, requestedSlug: string): PublicWebsiteData {
  const website = PublicWebsiteDataSchema.parse(value);
  if (website.slug !== requestedSlug) {
    throw new Error("Public website data slug did not match the requested slug.");
  }
  return website;
}
