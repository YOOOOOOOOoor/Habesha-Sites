import { SharedWebsiteContentV1Schema } from "./templateCatalog.js";

const restaurantImages = {
  diningRoom: { url: "/assets/templates/restaurant/dining-room.webp", alt: "Warmly lit restaurant dining room set for dinner" },
  platedDish: { url: "/assets/templates/restaurant/plated-dish.webp", alt: "Seasonal ingredients arranged for a composed dish" },
  tastingCourse: { url: "/assets/templates/restaurant/main-course.webp", alt: "Carefully plated main course" },
  chef: { url: "/assets/templates/restaurant/chef-at-work.webp", alt: "Chef preparing a meal in a restaurant kitchen" },
  table: { url: "/assets/templates/restaurant/intimate-tables.webp", alt: "Contemporary restaurant interior with intimate tables" },
  ingredients: { url: "/assets/templates/restaurant/ingredients.webp", alt: "Fresh vegetables and herbs ready for cooking" },
  pasta: { url: "/assets/templates/restaurant/fresh-pasta.webp", alt: "Fresh pasta with herbs and seasonal vegetables" },
  dessert: { url: "/assets/templates/restaurant/dessert.webp", alt: "Dessert finished with fresh fruit" },
  roomDetail: { url: "/assets/templates/restaurant/candlelit-table.webp", alt: "Restaurant table and candlelit dining details" },
};

/** Earlier versions linked these sample photos on Unsplash, and saved content can still hold those links. */
const bundledRestaurantPhotos: Record<string, string> = {
  "1414235077428-338989a2e8c0": "dining-room",
  "1547592180-85f173990554": "plated-dish",
  "1544025162-d76694265947": "main-course",
  "1577219491135-ce391730fb2c": "chef-at-work",
  "1517248135467-4c7edcad34c4": "intimate-tables",
  "1498837167922-ddd27525d352": "ingredients",
  "1473093295043-cdd812d0e601": "fresh-pasta",
  "1488477181946-6428a0291777": "dessert",
  "1559339352-11d035aa65de": "candlelit-table",
};

/** The bundled copy of a sample photo that saved content still links on Unsplash; any other URL is returned as it is. */
export function bundledRestaurantPhotoUrl(url: string): string {
  const id = /^https:\/\/images\.unsplash\.com\/photo-([0-9a-z-]+)(?:\?|$)/u.exec(url)?.[1];
  const file = id ? bundledRestaurantPhotos[id] : undefined;
  return file ? `/assets/templates/restaurant/${file}.webp` : url;
}

export const restaurantRendererCopyDefaults = {
  "restaurant-heritage": {
    "menu.intro": "From our kitchen", "menu.title": "A menu with room to wander.", "menu.description": "Seasonal ingredients, thoughtful technique, and a little space for the unexpected.",
    "menu.note": "Please share any allergies with our team. Our menu changes with the season.", "about.kicker": "A little about us", "about.body": "We work closely with the people who grow, catch, and make what comes to our kitchen. The result is a dining room shaped by the season and the people around the table.", "about.quote": "The best evenings never need to be hurried.",
    "gallery.kicker": "The room, the table, the season", "gallery.captions": "At the table|From the pass|A place to gather|In season", "team.kicker": "The people behind the evening", "contact.kicker": "Find your way to us",
    "home.hero.index": "A dining room for all seasons", "home.featured.kicker": "A few favorites", "home.featured.link": "View the full menu", "home.featured.empty": "Our current menu will be here soon.", "home.chef.kicker": "Care, craft, and curiosity", "home.chef.title": "A kitchen guided by the season.", "home.chef.link": "Meet our people", "home.experience.kicker": "A night at the table", "home.experience.title": "Come for dinner. Make an evening of it.", "home.experience.link": "Visit the dining room", "home.gallery.kicker": "The room in a few frames", "home.gallery.title": "Made for being here.", "home.gallery.link": "Step inside",
  },
  "restaurant-modern": {
    "menu.kicker": "THE GOOD STUFF", "menu.title": "Come curious. Leave full.", "menu.description": "Order for the table, follow your appetite, and see where the meal goes.", "menu.empty": "We are updating the menu. Check back shortly.", "menu.callout": "Eating with us should feel easy. Ask the team about ingredients, portions, and what’s especially good today.", "menu.item.note": "Tell us about allergies or dietary needs and we’ll help you find a good fit.", "about.kicker": "OUR KIND OF PLACE", "about.story.kicker": "NEIGHBORHOOD FIRST", "about.story.title": "Good things happen around a table.", "about.story.body": "We cook what looks good, make room for whoever shows up, and believe the best restaurants have a little bit of the whole neighborhood in them.", "about.link": "See what’s cooking", "about.stats": "MARKET LED|MADE TO SHARE|ALWAYS ROOM FOR ONE MORE", "gallery.kicker": "THE PLACE, IN MOTION", "gallery.captions": "Kitchen, just before service|Friends around the table|A little something from the pass|The room after dark|Good things in season", "team.kicker": "THE CREW", "contact.kicker": "SAME TIME, SAME TABLE?", "contact.caption": "Drop by. We’ll find you a seat.", "home.featured.kicker": "PICK A FAVORITE", "home.featured.link": "Full menu", "home.featured.empty": "A fresh menu is coming soon.", "home.splash.kicker": "NO OCCASION NEEDED", "home.splash.title": "Come as you are. Bring everyone.", "home.splash.link": "Find your way here", "home.chef.kicker": "A HUMAN-SIZED KITCHEN", "home.chef.title": "Made by people who care.", "home.chef.link": "Meet the crew", "home.gallery.kicker": "AROUND HERE", "home.gallery.title": "The room has a good energy.", "home.gallery.link": "See the gallery",
  },
} as const;

export function createRestaurantRendererCopyDefaults(style: "luxury" | "modern") {
  const defaults: Record<string, string> = style === "luxury" ? { ...restaurantRendererCopyDefaults["restaurant-heritage"] } : { ...restaurantRendererCopyDefaults["restaurant-modern"] };
  Object.assign(defaults, style === "luxury" ? {
    "menu.empty": "Our current menu will be here soon.", "menu.empty.title": "The menu is taking shape.", "menu.priceFallback": "Market", "menu.item.priceFallback": "Market price",
    "menu.item.back": "Back to the menu", "menu.item.missing": "That dish has left the menu.", "menu.item.missingLink": "See the current menu",
    "about.link": "Explore the menu", "faq.kicker": "FAQ",
    "home.hero.note": "take your time", "home.hero.secondary": "Find us", "home.info.hours": "Hours", "home.info.address": "Find us", "home.info.phone": "Call",
    "home.reviews.kicker": "From the dining room", "home.reviews.favourites": "Guests’ favourites", "home.reviews.cta": "Tried something? Leave a review on its dish page.", "home.reviews.ctaLink": "Browse the menu",
    "home.visit.kicker": "Come and see us", "home.visit.title": "Pull up a chair.", "home.visit.link": "All the details", "home.visit.maps": "Open in maps",
  } : {
    "menu.priceFallback": "Market", "menu.item.priceFallback": "Market price", "menu.item.back": "All the good stuff",
    "menu.item.kickerSuffix": "MADE HERE", "menu.item.missing": "That dish is off the menu.", "menu.item.missingLink": "Find something else",
    "menu.category.kicker": "ON THE TABLE", "hero.stamp": "OPEN TABLE", "faq.kicker": "FAQ",
  });
  defaults["faq.title"] = "A few questions";
  defaults["testimonials.title"] = style === "luxury" ? "Kind words from our guests" : "Good words from good people";
  return defaults;
}

export function createRestaurantAppearanceDefaults(style: "luxury" | "modern") {
  return style === "luxury" ? {
    palette: { primary: "#C42A1C", accent: "#241A15", background: "#F6ECDC", surface: "#FFF8EE", text: "#241A15", mutedText: "#6E5E52", border: "#E3D3BC" },
    typography: { headingFont: "Fraunces", bodyFont: "DM Sans" },
    sectionSpacing: "standard" as const,
  } : {
    palette: { primary: "#E35E36", accent: "#D6EF61", background: "#F5F2EA", surface: "#FFFFFF", text: "#1C211D", mutedText: "#5D645E", border: "#D9DDD5" },
    typography: { headingFont: "Manrope", bodyFont: "DM Sans" },
    sectionSpacing: "standard" as const,
  };
}

export function createRestaurantCatalogDefaults(name: string, style: "luxury" | "modern") {
  const luxury = style === "luxury";
  const categories = luxury ? [
    { id: "first-course", name: "First Course", description: "A quiet opening, guided by the season.", items: [
      { id: "garden-tart", name: "Garden Tart", description: "Young vegetables, cultured cream, green herbs.", price: "18", image: restaurantImages.platedDish },
      { id: "smoked-fish", name: "Smoked River Fish", description: "Citrus, fennel, crisp rye.", price: "22", image: restaurantImages.ingredients },
    ] },
    { id: "main-course", name: "Main Course", description: "Thoughtful plates from land and water.", items: [
      { id: "ember-roasted", name: "Ember-Roasted Lamb", description: "Slow-roasted shoulder, bitter greens, warm spice.", price: "42", image: restaurantImages.tastingCourse },
      { id: "market-pasta", name: "Market Pasta", description: "Hand-cut pasta, wild mushrooms, aged cheese.", price: "34", image: restaurantImages.pasta },
    ] },
    { id: "after", name: "After", description: "A final note, never an afterthought.", items: [
      { id: "honey-cream", name: "Honey & Cream", description: "Set cream, orchard fruit, toasted oats.", price: "14", image: restaurantImages.dessert },
    ] },
  ] : [
    { id: "small-plates", name: "Small Plates", description: "Start somewhere. Share everything.", items: [
      { id: "charred-carrots", name: "Charred Carrots", description: "Whipped feta, chili crunch, crisp flatbread.", price: "12", image: restaurantImages.platedDish },
      { id: "crispy-cauliflower", name: "Crispy Cauliflower", description: "Green tahini, pickled shallot, fresh herbs.", price: "14", image: restaurantImages.ingredients },
    ] },
    { id: "from-the-fire", name: "From the Fire", description: "Big flavor, bright sides, made for passing around.", items: [
      { id: "market-fish", name: "Market Fish", description: "Citrus butter, charred lemon, herb salad.", price: "28", image: restaurantImages.tastingCourse },
      { id: "herb-pasta", name: "Green Herb Pasta", description: "Fresh pasta, basil, parmesan, toasted seeds.", price: "24", image: restaurantImages.pasta },
    ] },
    { id: "something-sweet", name: "Something Sweet", description: "A little more room is always a good idea.", items: [
      { id: "stone-fruit", name: "Stone Fruit Sundae", description: "Roasted fruit, vanilla cream, sesame brittle.", price: "11", image: restaurantImages.dessert },
    ] },
  ];
  const pagePaths = [
    { id: "home", title: "Home", path: "/" },
    { id: "menu", title: "Menu", path: "/menu", content: "A seasonal menu built for lingering, sharing, and finding something new." },
    { id: "about", title: "Our Story", path: "/about", content: luxury ? "A small dining room with a generous point of view. We cook with care, welcome without ceremony, and let each season set the table." : "Good food brings a room together. We follow the market, turn up the music, and make space for one more at the table." },
    { id: "gallery", title: "Gallery", path: "/gallery", content: "A few moments from the kitchen, the table, and the changing season." },
    { id: "contact", title: "Visit", path: "/contact", content: "Find us in the neighborhood. Walk-ins are welcome whenever a table is free." },
    { id: "team", title: "Our Team", path: "/team", content: "Meet the people who bring the room and kitchen to life." },
  ];
  const content = SharedWebsiteContentV1Schema.parse({
    schema: { family: "shared", version: 1 },
    identity: { name, tagline: luxury ? "A considered table, an open door." : "Come hungry. Leave happy." },
    hero: { title: luxury ? "A quieter kind\nof occasion." : "Good food.\nGood company.\nNo big plan.", text: luxury ? "Season-led cooking, warm hospitality, and an evening that finds its own pace." : "A lively neighborhood kitchen serving bright, generous plates from market to table.", image: luxury ? restaurantImages.diningRoom : restaurantImages.table, primaryAction: { label: luxury ? "Discover the menu" : "Get into the menu", href: "/menu" }, ...(luxury ? {} : { secondaryAction: { label: "What we’re about", href: "/about" } }) },
    introduction: { title: luxury ? "Come as you are. Stay a little." : "Made for the middle of everything.", body: luxury ? "We bring together thoughtful cooking and an easy welcome. The menu moves with the market; the room is yours for as long as the evening lasts." : "Drop in after work, bring the whole table, or make a night of it. We cook over fire, keep the playlist moving, and save room for dessert." , image: luxury ? restaurantImages.roomDetail : restaurantImages.ingredients, action: { label: luxury ? "Our story" : "A bit more about us", href: "/about" } },
    navigation: luxury ? [{ label: "Our Story", href: "/about" }, { label: "The Menu", href: "/menu" }, { label: "The Room", href: "/gallery" }, { label: "Our People", href: "/team" }, { label: "Visit", href: "/contact" }] : [{ label: "Home", href: "/" }, { label: "Our story", href: "/about" }, { label: "Menu", href: "/menu" }, { label: "Gallery", href: "/gallery" }, { label: "Team", href: "/team" }, { label: "Find us", href: "/contact" }],
    pages: pagePaths,
    gallery: [restaurantImages.diningRoom, restaurantImages.platedDish, restaurantImages.chef, restaurantImages.table, restaurantImages.ingredients, restaurantImages.roomDetail],
    contact: { email: "hello@example.com", phone: "+1 555 014 2020", address: "18 Market Lane, Central District", hours: [{ label: "Tuesday–Thursday", value: "5:00 pm – 10:00 pm" }, { label: "Friday–Saturday", value: "5:00 pm – 11:00 pm" }, { label: "Sunday–Monday", value: "Closed" }] },
    faq: [],
    seo: { title: name, description: luxury ? "Season-led fine dining with a warm, unhurried welcome." : "A lively neighborhood restaurant for market-fresh food and good company." },
    modules: { menu: { version: 1, categories }, restaurant: { version: 1, brandDescriptor: luxury ? "Dining Room" : "KITCHEN · BAR · PEOPLE", headerAction: { label: luxury ? "Plan a visit" : "Come through", href: "/contact" }, footerDescription: luxury ? "Good food, generous company, and time well spent." : "GOOD FOOD, NO FUSS", copyrightText: luxury ? "© {year} {name}" : "GOOD FOOD, NO FUSS · © {year}", menuHeading: luxury ? "From the kitchen" : "On the table now", heroEyebrow: luxury ? "A considered table, an open door." : "GOOD FOOD, GOOD PEOPLE", heroImageCaption: luxury ? "A table for the evening" : "Market to table, every day", introductionEyebrow: luxury ? "A thoughtful kind of welcome" : "A NEIGHBORHOOD KITCHEN" }, team: { version: 1, members: [
      { id: "head-chef", name: luxury ? "Mara Bekele" : "Jonah Tesfaye", role: "Head Chef", biography: "A market-led cook who believes a memorable meal starts with excellent ingredients.", image: restaurantImages.chef },
      { id: "restaurant-director", name: luxury ? "Elias Morgan" : "Samira Cole", role: "Restaurant Director", biography: "Here to make every visit feel easy, generous, and worth repeating.", image: restaurantImages.roomDetail },
    ] } },
  });
  content.modules.restaurant ??= { version: 1 };
  content.modules.restaurant.rendererCopy = createRestaurantRendererCopyDefaults(style);
  content.modules.restaurant.appearance = createRestaurantAppearanceDefaults(style);
  return content;
}
