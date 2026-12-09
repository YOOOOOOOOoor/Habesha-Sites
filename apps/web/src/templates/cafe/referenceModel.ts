export type PreviewRoute =
  | { page: "home"; anchor?: "featured" | "about" | "gallery" | "contact" }
  | { page: "menu"; categoryId?: string }
  | { page: "menu-item"; itemSlug: string };

export interface MediaAsset {
  id: string;
  url: string;
  title: string;
  alt: string;
  category: "Interior" | "Coffee" | "Food" | "Upload";
}

export interface CafeWebsiteData {
  sections: { hero: boolean; featured: boolean; about: boolean; gallery: boolean; contact: boolean };
  navigation?: { hero: boolean; featured: boolean; about: boolean; gallery: boolean; contact: boolean };
  hero: { businessName: string; headline: string; description: string; imageId: string | null; imagePosition?: string; primaryButtonText: string; secondaryButton: { enabled: boolean; text: string }; supportingInfo: { enabled: boolean; text: string } };
  featuredMenu: { enabled: boolean; heading: string; description: string };
  about: { heading: string; story: string; supportingDescription: string; imageId: string | null; additionalInfo: { enabled: boolean; foundedYear: string; originNote: string } };
  gallery: { heading: string; description: string; items: { id: string; imageId: string; caption: string; alt: string }[] };
  contact: { heading: string; address: string; phone: string; email: string; mapAddress: string; mapCoordinates?: { latitude: number; longitude: number }; openingHours: { enabled: boolean; weekdays: string; saturday: string; sunday: string }; socialLinks: { enabled: boolean; instagram: string; facebook: string; whatsapp: string; instagramUrl?: string; facebookUrl?: string; whatsappUrl?: string } };
  menuCategories: { id: string; name: string; description: string; type?: "drinks" | "food" }[];
  menuItems: { id: string; categoryId: string; name: string; slug: string; description: string; price: number; currency: string; imageId: string | null; featured: boolean }[];
  design: { primaryColor: string; secondaryColor: string; backgroundColor: string; textColor: string; typographyId: string; cornerStyle: "sharp" | "rounded" | "soft"; heroLayout: "split" | "backdrop"; headerStyle: "left" | "centered" };
  settings: { slug: string };
}

export const TYPOGRAPHY_OPTIONS = [
  { id: "editorial-serif", displayFont: '"Fraunces", Georgia, serif', bodyFont: '"Plus Jakarta Sans", sans-serif' },
  { id: "classic-bistro", displayFont: '"Playfair Display", Georgia, serif', bodyFont: '"DM Sans", sans-serif' },
  { id: "modern-geometric", displayFont: '"Plus Jakarta Sans", sans-serif', bodyFont: '"Manrope", sans-serif' },
  { id: "refined-heritage", displayFont: '"Cormorant Garamond", Georgia, serif', bodyFont: '"DM Sans", sans-serif' },
] as const;

export function resolveMediaAsset(assets: MediaAsset[], id: string | null | undefined) {
  return id ? assets.find((asset) => asset.id === id) : undefined;
}

export function formatPrice(amount: number, currency: string): string {
  try { return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount); }
  catch { return `${amount} ${currency}`; }
}

export function isColorDark(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/iu.test(clean)) return false;
  const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(clean.slice(offset, offset + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.28;
}
