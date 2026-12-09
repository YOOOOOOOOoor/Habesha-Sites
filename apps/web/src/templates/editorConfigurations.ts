import type { TemplateCategory } from "@habesha/contracts";

export type TemplateEditorConfiguration = {
  category: TemplateCategory;
  label: string;
  family: "cafe-v3" | "restaurant-shared-v1" | "personal-shared-v1" | "interior-shared-v1" | "business-shared-v1" | "ecommerce-v1";
  sections: readonly string[];
  available: boolean;
};

/** Category-owned editor capabilities. Renderer-specific template differences
 * remain attached to each catalog template; these defaults describe the editor
 * surface a future template in that category can opt into. */
export const templateEditorConfigurations: Readonly<Record<TemplateCategory, TemplateEditorConfiguration>> = {
  "cafe-bakery": {
    category: "cafe-bakery",
    label: "Café & Bakery",
    family: "cafe-v3",
    sections: ["identity", "navigation", "hero", "about", "menu", "products", "pages", "gallery", "contact", "faq", "custom-sections", "appearance", "seo"],
    available: true,
  },
  restaurant: {
    category: "restaurant",
    label: "Restaurant",
    family: "restaurant-shared-v1",
    sections: ["identity", "navigation", "hero", "introduction", "pages", "menu", "gallery", "contact", "faq", "team", "testimonials", "appearance", "seo"],
    available: true,
  },
  personal: {
    category: "personal",
    label: "Personal",
    family: "personal-shared-v1",
    sections: ["identity", "navigation", "hero", "biography", "skills", "experience", "projects", "services", "testimonials", "contact", "social", "seo"],
    available: false,
  },
  "furniture-interior": {
    category: "furniture-interior",
    label: "Furniture & Interior",
    family: "interior-shared-v1",
    sections: ["identity", "navigation", "hero", "introduction", "collections", "projects", "project-details", "about", "services", "gallery", "contact", "seo"],
    available: false,
  },
  "business-services": {
    category: "business-services",
    label: "Business & Services",
    family: "business-shared-v1",
    sections: ["identity", "branding", "navigation", "hero", "introduction", "services", "service-details", "about", "team", "testimonials", "gallery", "contact", "faq", "seo"],
    available: false,
  },
  "e-commerce": {
    category: "e-commerce",
    label: "E-commerce",
    family: "ecommerce-v1",
    sections: ["identity", "navigation", "hero", "products", "gallery", "contact", "seo"],
    available: true,
  },
};

export function getTemplateEditorConfiguration(category: TemplateCategory): TemplateEditorConfiguration {
  return templateEditorConfigurations[category];
}
