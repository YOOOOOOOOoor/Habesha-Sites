import { z } from "zod";

export const CafeTemplateDesignIdSchema = z.enum([
  "modern-editorial",
  "premium-coffee",
  "minimal-cafe",
  "artisan-roastery",
  "contemporary-bistro",
  "ethiopian-heritage",
  "sunday-social",
  "butter-crumb",
  "cafe-urban",
  "cafe-heritage",
]);
export type CafeTemplateDesignId = z.infer<typeof CafeTemplateDesignIdSchema>;

/** Café designs available for new assignments and homepage demonstrations. */
export const SelectableCafeTemplateIdSchema = z.enum([
  "modern-editorial",
  "cafe-urban",
  "cafe-heritage",
  "butter-crumb",
]);
export type SelectableCafeTemplateId = z.infer<typeof SelectableCafeTemplateIdSchema>;
