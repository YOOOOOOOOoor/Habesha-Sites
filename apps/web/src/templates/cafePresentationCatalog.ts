import type { CafeTemplateDesignId } from "@habesha/contracts";

export interface CafePresentationTemplateDefinition {
  id: CafeTemplateDesignId;
  name: string;
  description: string;
}

/** Active Café & Bakery designs. Legacy IDs remain contract-only for saved content compatibility. */
export const cafePresentationTemplates: readonly CafePresentationTemplateDefinition[] = [
  { id: "modern-editorial", name: "Signature", description: "The original Habesha look: expressive editorial type, warm paper, and generous food photography." },
  { id: "cafe-urban", name: "Urban", description: "A bold city café with editorial type, asymmetric composition, and an assured coffee-bar atmosphere." },
  { id: "cafe-heritage", name: "Heritage", description: "A warm Ethiopian-inspired café rooted in shared coffee, thoughtful craft, and generous hospitality." },
];

export function listCafePresentationTemplates(): ReadonlyArray<CafePresentationTemplateDefinition> {
  return cafePresentationTemplates;
}
