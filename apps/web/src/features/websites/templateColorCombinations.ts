import type { ColorCombination } from "./ColorCombinationsPanel";
import { builtInCafeOriginalColors } from "@/templates/cafe/builtInCafeContent";

const originalRestaurantPalettes: Record<string, Record<string, string>> = {
  "restaurant-heritage": { primary: "#C42A1C", accent: "#241A15", background: "#F6ECDC", surface: "#FFF8EE", text: "#241A15", mutedText: "#6E5E52", border: "#E3D3BC" },
  "restaurant-modern": { primary: "#E35E36", accent: "#D6EF61", background: "#F5F2EA", surface: "#FFFFFF", text: "#1C211D", mutedText: "#5D645E", border: "#D9DDD5" },
};

const originalPersonalPalettes: Record<string, Record<string, string>> = {
  "personal-portfolio": { primary: "#F28A3C", accent: "#5DB8E8", background: "#2E3033", surface: "#33363A", text: "#ECEAE5", mutedText: "#A3A6A8", border: "#3A3D41" },
  "personal-brand": { primary: "#6949DF", secondary: "#D8EF68", accent: "#FF654D", background: "#F4F0E8", surface: "#F4F0E8", text: "#221C29", mutedText: "#756D78", border: "#D9D2D2" },
};

export function originalColorCombination(templateId: string, generatedColors?: Record<string, string>): ColorCombination {
  const colors = generatedColors ?? builtInCafeOriginalColors[templateId] ?? originalRestaurantPalettes[templateId] ?? originalPersonalPalettes[templateId]
    ?? (templateId === "ecommerce-brutalist" ? { primary: "#F5E900", secondary: "#D1C700", background: "#FFFFFF", text: "#111111" } : undefined);
  if (!colors) throw new Error(`No original color tokens are registered for template ${templateId}.`);
  return { id: `${templateId}-original-design`, name: "Original Design", colors, original: true };
}

export function matchesOriginalColorCombination(templateId: string, values: Record<string, string> | undefined, generatedColors?: Record<string, string>): boolean {
  if (!values) return false;
  const original = originalColorCombination(templateId, generatedColors).colors;
  return ["primary", "background", "text"].every((key) => values[key] && original[key] && values[key]!.toUpperCase() === original[key]!.toUpperCase())
    && ["secondary", "accent", "surface", "mutedText", "border"].every((key) => values[key] === undefined || original[key] === undefined || values[key]!.toUpperCase() === original[key]!.toUpperCase());
}

const cafeProfiles: Record<string, { base: string; accents: [string, string, string, string, string] }> = {
  "modern-editorial": { base: "Editorial", accents: ["#31594A", "#B85B42", "#455D78", "#8B6339", "#72527A"] },
  "premium-coffee": { base: "Roastery", accents: ["#4B2F25", "#A85E3D", "#6F5035", "#3D5860", "#78424A"] },
  "minimal-cafe": { base: "Minimal", accents: ["#444B45", "#9B604A", "#536B72", "#7D6A43", "#665678"] },
  "artisan-roastery": { base: "Artisan", accents: ["#3E4D38", "#AC573B", "#495A69", "#85613A", "#714B61"] },
  "contemporary-bistro": { base: "Bistro", accents: ["#293D48", "#9D503C", "#69723D", "#806044", "#674C67"] },
  "ethiopian-heritage": { base: "Heritage", accents: ["#6B3539", "#9B552E", "#355956", "#80652F", "#59436B"] },
  "sunday-social": { base: "Sunday", accents: ["#4C694E", "#C15E49", "#52748A", "#A7793E", "#89607B"] },
  "butter-crumb": { base: "Butter & Crumb", accents: ["#87513A", "#526A52", "#A05B6A", "#657A8B", "#866C43"] },
  "cafe-urban": { base: "Urban", accents: ["#37464D", "#A34E3C", "#637245", "#825C42", "#705475"] },
  "cafe-heritage": { base: "Heritage Cafe", accents: ["#5F3E3C", "#9A602E", "#405B51", "#7D683A", "#57486A"] },
};
const cafeSurfaces = [
  { background: "#F5F0E6", text: "#29241F", secondary: "#8B7555" },
  { background: "#F8F5EF", text: "#262724", secondary: "#77715E" },
  { background: "#EAEDE8", text: "#232927", secondary: "#69776F" },
  { background: "#F1E8DD", text: "#30251F", secondary: "#8A6A56" },
  { background: "#E8E8E2", text: "#252625", secondary: "#707066" },
];

function combosFromProfile(id: string): ColorCombination[] {
  const profile = cafeProfiles[id] ?? cafeProfiles["modern-editorial"]!;
  return profile.accents.map((primary, index) => ({
    id: `${id}-color-${index + 1}`, name: `${profile.base} ${["Warm Stone", "Garden Linen", "Coastal Slate", "Roasted Clay", "Evening Plum"][index]}`,
    colors: { primary, secondary: cafeSurfaces[index]!.secondary, background: cafeSurfaces[index]!.background, text: cafeSurfaces[index]!.text },
  }));
}

const restaurantPalettes: Record<string, ColorCombination[]> = {
  "restaurant-heritage": [
    { id: "heritage-evening", name: "Evening (Black & Gold)", colors: { primary: "#A77B42", accent: "#C6A56A", background: "#171513", surface: "#211E1A", text: "#F3EBDD", mutedText: "#B9AE9D", border: "#40372B" } },
    { id: "heritage-wine", name: "Wine & Brass", colors: { primary: "#743D43", accent: "#C49A62", background: "#21191A", surface: "#2B2021", text: "#F3E9DC", mutedText: "#C1AA9D", border: "#493435" } },
    { id: "heritage-forest", name: "Forest & Copper", colors: { primary: "#47614D", accent: "#C47A4A", background: "#1C211D", surface: "#272D28", text: "#F0EBDD", mutedText: "#B5B9A9", border: "#3D493F" } },
    { id: "heritage-midnight", name: "Midnight & Champagne", colors: { primary: "#465A70", accent: "#D1B579", background: "#191D23", surface: "#242A31", text: "#F0EEE8", mutedText: "#B5BBC3", border: "#3B4652" } },
    { id: "heritage-terracotta", name: "Terracotta & Parchment", colors: { primary: "#A4543D", accent: "#D6AD72", background: "#F2E9DB", surface: "#FBF6ED", text: "#332722", mutedText: "#79685D", border: "#D7C8B7" } },
    { id: "heritage-olive", name: "Olive & Linen", colors: { primary: "#697047", accent: "#B88B53", background: "#F2EFE4", surface: "#FBF9F1", text: "#302F25", mutedText: "#777568", border: "#D6D2C2" } },
  ],
  "restaurant-modern": [
    { id: "modern-citrus", name: "Citrus Market", colors: { primary: "#28665A", accent: "#D7E85A", background: "#F5F3E9", surface: "#FFFDF6", text: "#202B27", mutedText: "#64716A", border: "#D9DED0" } },
    { id: "modern-tomato", name: "Tomato & Herb", colors: { primary: "#B64C39", accent: "#6C813E", background: "#F7F0E7", surface: "#FFFBF5", text: "#302621", mutedText: "#786A5F", border: "#DED2C3" } },
    { id: "modern-blue", name: "Blue Table", colors: { primary: "#3E657D", accent: "#DAA65E", background: "#EDF2F2", surface: "#FFFFFF", text: "#202B32", mutedText: "#63717A", border: "#D2DDE0" } },
    { id: "modern-plum", name: "Plum & Apricot", colors: { primary: "#76506B", accent: "#E39A6B", background: "#F5EEF0", surface: "#FFFAFA", text: "#30252E", mutedText: "#786B76", border: "#DED2DC" } },
    { id: "modern-saffron", name: "Saffron & Slate", colors: { primary: "#4C5E60", accent: "#D89A3D", background: "#F3F0E8", surface: "#FFFDF8", text: "#252B2B", mutedText: "#697171", border: "#D9D8CE" } },
  ],
};

const personalPalettes: Record<string, ColorCombination[]> = {
  "personal-portfolio": [
    { id: "portfolio-ochre", name: "Ochre Studio", colors: { primary: "#355D50", accent: "#D08B42", background: "#151915", surface: "#202721", text: "#F1F0E9", mutedText: "#A7AEA6", border: "#39443B" } },
    { id: "portfolio-cobalt", name: "Cobalt & Chalk", colors: { primary: "#4B63A4", accent: "#E2A24C", background: "#17191F", surface: "#222631", text: "#F4F2EC", mutedText: "#ABB0BC", border: "#3A4050" } },
    { id: "portfolio-rose", name: "Rosewood Digital", colors: { primary: "#865367", accent: "#D79D75", background: "#1C171A", surface: "#292126", text: "#F2ECE8", mutedText: "#B7A8AA", border: "#47383E" } },
    { id: "portfolio-teal", name: "Deep Teal", colors: { primary: "#317574", accent: "#D1AE68", background: "#121A1B", surface: "#1C292A", text: "#EEF2EC", mutedText: "#A5B6B2", border: "#344849" } },
    { id: "portfolio-copper", name: "Copper & Ink", colors: { primary: "#A65D3F", accent: "#DFAD61", background: "#191614", surface: "#28221D", text: "#F2EEE8", mutedText: "#B5A99D", border: "#473A30" } },
  ],
  "personal-brand": [
    { id: "brand-clay", name: "Clay & Lilac", colors: { primary: "#7554A8", secondary: "#D9B5C3", accent: "#C75B48", background: "#F4EEE8", surface: "#FFF9F3", text: "#2A2429", mutedText: "#776F78", border: "#DCD1D1" } },
    { id: "brand-olive", name: "Olive Orchard", colors: { primary: "#536A49", secondary: "#DCE6A4", accent: "#C75D4A", background: "#F2F0E5", surface: "#FCFAF0", text: "#292B24", mutedText: "#737568", border: "#D7D8C8" } },
    { id: "brand-ink", name: "Ink & Marigold", colors: { primary: "#51417D", secondary: "#E2C45B", accent: "#C15A48", background: "#F1EEE8", surface: "#FFFCF5", text: "#28252D", mutedText: "#716E78", border: "#D9D4D3" } },
    { id: "brand-coast", name: "Coastal Story", colors: { primary: "#386E78", secondary: "#C5E1D4", accent: "#C65C49", background: "#EEF3EF", surface: "#FAFFFB", text: "#222C2C", mutedText: "#667577", border: "#D0DEDC" } },
    { id: "brand-saffron", name: "Saffron Journal", colors: { primary: "#73518F", secondary: "#E8CF7B", accent: "#B85C3F", background: "#F5EFE4", surface: "#FFF9ED", text: "#30271F", mutedText: "#7A7064", border: "#DED2C0" } },
  ],
};

const ecommercePalettes: ColorCombination[] = [
  { id: "store-cobalt", name: "Cobalt Supply", colors: { primary: "#3157D5", accent: "#F2D94E", background: "#FFFFFF", surface: "#F5F5F1", text: "#111111", mutedText: "#444444", border: "#111111" } },
  { id: "store-tangerine", name: "Tangerine Works", colors: { primary: "#F06435", accent: "#C5E84C", background: "#FFF9F0", surface: "#FFFFFF", text: "#201713", mutedText: "#59483F", border: "#201713" } },
  { id: "store-lime", name: "Acid Lime", colors: { primary: "#B9D92C", accent: "#6448D8", background: "#FAFAF5", surface: "#FFFFFF", text: "#151515", mutedText: "#4D4D4D", border: "#151515" } },
  { id: "store-pink", name: "Hot Pink Studio", colors: { primary: "#E94A89", accent: "#F4D849", background: "#FFF9FC", surface: "#FFFFFF", text: "#21141B", mutedText: "#5B4551", border: "#21141B" } },
  { id: "store-sky", name: "Skyline Goods", colors: { primary: "#39A9D6", accent: "#F1B83D", background: "#F6FBFD", surface: "#FFFFFF", text: "#15252D", mutedText: "#48606B", border: "#15252D" } },
];

function generatedTemplateCombos(templateId: string): ColorCombination[] {
  let hueSeed = 0;
  for (const character of templateId) hueSeed = (hueSeed * 31 + character.charCodeAt(0)) % 360;
  const color = (hue: number, saturation: number, lightness: number) => {
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const part = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
    const offset = lightness - chroma / 2;
    const [red, green, blue] = hue < 60 ? [chroma, part, 0] : hue < 120 ? [part, chroma, 0] : hue < 180 ? [0, chroma, part] : hue < 240 ? [0, part, chroma] : hue < 300 ? [part, 0, chroma] : [chroma, 0, part];
    return `#${[red, green, blue].map((value) => Math.round((value + offset) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  };
  return [0, 1, 2, 3, 4].map((index) => {
    const hue = (hueSeed + index * 61) % 360;
    return { id: `${templateId}-color-${index + 1}`, name: `Template Colorway ${index + 1}`, colors: { primary: color(hue, 0.5, 0.34), secondary: color((hue + 35) % 360, 0.24, 0.54), background: ["#F5F0E8", "#F0F2ED", "#F5EEF0", "#EEF2F3", "#F3EFE7"][index]!, text: ["#29241F", "#242925", "#2B2329", "#22292D", "#2B271F"][index]! } };
  });
}

export function colorAlternatives(templateId: string): ColorCombination[] {
  const options = templateId === "ecommerce-brutalist" ? ecommercePalettes.map((option) => ({ ...option, colors: { primary: option.colors.primary, secondary: option.colors.accent, background: option.colors.background, text: option.colors.text } }))
    : cafeProfiles[templateId] ? combosFromProfile(templateId)
      : restaurantPalettes[templateId] ?? personalPalettes[templateId] ?? generatedTemplateCombos(templateId);
  return options.slice(0, 4);
}
