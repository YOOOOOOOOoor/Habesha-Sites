import type { Product, ProductCategory } from "@habesha/contracts";

/**
 * Example products for the storefront design's public preview, so visitors can see the shop, a product page
 * and the cart in use. They are only part of the preview: new shops still start empty.
 */
const id = (group: number, index: number) => `5a3e1e00-000${group}-4000-8000-${String(index).padStart(12, "0")}`;
const ADDED = "2026-01-05T08:00:00.000Z";

export const sampleStoreCategories: ProductCategory[] = [
  { id: id(1, 1), name: "Carry", slug: "carry", order: 0 },
  { id: id(1, 2), name: "Home & desk", slug: "home-and-desk", order: 1 },
  { id: id(1, 3), name: "Wear", slug: "wear", order: 2 },
];
const [carry, home, wear] = sampleStoreCategories.map((category) => category.id) as [string, string, string];

type Sample = Pick<Product, "slug" | "name" | "shortDescription" | "description" | "price"> & Partial<Pick<Product, "salePrice" | "colors" | "availability" | "featured">> & {
  categoryId: string;
  alt: string;
  sizes?: string[];
  specs: Array<[name: string, value: string]>;
};

const samples: Sample[] = [
  { slug: "everyday-tote", name: "Everyday tote", categoryId: carry, price: "1450", featured: true, colors: ["Yellow", "Black"], alt: "Yellow canvas tote bag printed with the words Good Stuff",
    shortDescription: "Heavy canvas. Holds the market run.", description: "A thick cotton canvas tote with long handles that sit comfortably on the shoulder and an inside pocket for keys and phone.",
    specs: [["Material", "Cotton canvas"], ["Size", "38 × 42 cm"], ["Care", "Cold wash, dry flat"]] },
  { slug: "city-backpack", name: "City backpack", categoryId: carry, price: "3900", salePrice: "3200", colors: ["Red", "Navy"], alt: "Red backpack with a white front pocket",
    shortDescription: "Laptop, lunch and a spare layer.", description: "A roomy everyday backpack with a padded laptop sleeve, two side pockets and one big front pocket that is easy to reach.",
    specs: [["Volume", "20 litres"], ["Laptop", "Up to 15 inches"], ["Closure", "Zip and buckle"]] },
  { slug: "steel-bottle", name: "Steel bottle", categoryId: carry, price: "950", alt: "Mint steel water bottle with a black cap",
    shortDescription: "Cold all day. Hot all morning.", description: "A double-walled steel bottle that keeps drinks cold for a full day, with a wide mouth that is easy to fill and clean.",
    specs: [["Volume", "750 ml"], ["Material", "Stainless steel"]] },
  { slug: "speckled-mug", name: "Speckled mug", categoryId: home, price: "480", featured: true, alt: "White speckled mug filled with coffee",
    shortDescription: "A big mug for slow mornings.", description: "A generous stoneware mug with a hand-speckled glaze, so no two are quite the same.",
    specs: [["Volume", "350 ml"], ["Material", "Stoneware"], ["Care", "Dishwasher safe"]] },
  { slug: "arc-lamp", name: "Arc desk lamp", categoryId: home, price: "2750", featured: true, alt: "Black arc desk lamp with a yellow shade",
    shortDescription: "Warm light, exactly where you want it.", description: "A steel desk lamp with a turning shade and a heavy base that stays put. Takes a standard bulb.",
    specs: [["Height", "52 cm"], ["Bulb", "E27, not included"], ["Cable", "1.8 m"]] },
  { slug: "soy-candle", name: "Slow-down candle", categoryId: home, price: "620", alt: "White jar candle with a yellow Slow Down label",
    shortDescription: "Citrus, coffee blossom, a little smoke.", description: "A soy wax candle poured in small batches. Keep the jar for pens once it is finished.",
    specs: [["Burn time", "About 40 hours"], ["Wax", "Soy"]] },
  { slug: "dot-notebook", name: "Dot-grid notebook", categoryId: home, price: "350", alt: "Yellow notebook with a red elastic band",
    shortDescription: "For notes, lists and half ideas.", description: "A hardback notebook that opens flat, with thick dot-grid pages and an elastic band to keep it shut in a bag.",
    specs: [["Pages", "160"], ["Size", "A5"], ["Paper", "100 gsm"]] },
  { slug: "pencil-cup", name: "Pencil cup", categoryId: home, price: "540", alt: "Red ribbed cup holding pencils and a pen",
    shortDescription: "Gives your pens a home.", description: "A ribbed ceramic cup with a cork base, sized for pens, brushes or a small plant.",
    specs: [["Height", "11 cm"], ["Material", "Ceramic"]] },
  { slug: "heavy-tee", name: "Heavyweight tee", categoryId: wear, price: "1100", colors: ["White", "Black"], sizes: ["S", "M", "L", "XL"], alt: "White T-shirt with a red circle that says OK",
    shortDescription: "Thick cotton. Boxy fit. Just OK.", description: "A boxy T-shirt in thick combed cotton that keeps its shape wash after wash.",
    specs: [["Material", "100% cotton"], ["Weight", "240 gsm"], ["Fit", "Boxy, true to size"]] },
  { slug: "six-panel-cap", name: "Six-panel cap", categoryId: wear, price: "780", availability: "preorder", alt: "Green cap with a mint brim and a small yellow patch",
    shortDescription: "Says hi so you don’t have to.", description: "A soft cotton cap with a curved brim and an adjustable strap. The next batch is on its way.",
    specs: [["Material", "Cotton twill"], ["Size", "One size, adjustable"]] },
  { slug: "studio-headphones", name: "Studio headphones", categoryId: wear, price: "5600", salePrice: "4900", featured: true, colors: ["White", "Black"], alt: "White headphones with a yellow headband",
    shortDescription: "Big sound. Soft on the ears.", description: "Over-ear wireless headphones with soft cushions, a folding headband and a cable for when the battery runs out.",
    specs: [["Battery", "Up to 30 hours"], ["Connection", "Bluetooth and 3.5 mm"], ["In the box", "Cable and pouch"]] },
  { slug: "block-sunglasses", name: "Block sunglasses", categoryId: wear, price: "1250", alt: "Chunky red sunglasses with dark lenses",
    shortDescription: "Chunky frames for bright days.", description: "Bold, lightweight frames with dark UV400 lenses and sturdy metal hinges.",
    specs: [["Lenses", "UV400"], ["Frame", "Acetate"]] },
];

export const sampleStoreProducts: Product[] = samples.map(({ alt, sizes, specs, ...sample }, index) => ({
  ...sample,
  id: id(2, index + 1),
  images: [{ id: id(3, index + 1), imageUrl: `/assets/templates/ecommerce-brutalist/${sample.slug}.svg`, alt }],
  colors: sample.colors ?? [],
  variants: sizes ? [{ id: id(4, index + 1), name: "Size", options: sizes }] : [],
  specifications: specs.map(([name, value]) => ({ name, value })),
  availability: sample.availability ?? "available",
  featured: sample.featured ?? false,
  publicationStatus: "published",
  createdAt: ADDED,
  updatedAt: ADDED,
}));
