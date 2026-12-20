/**
 * Every customer-facing sentence of the guided first-time experience: the creation wizard's help,
 * the type lock explanation, the editor tour and the "Edit website" naming. Kept in one module so
 * the next phase can add an Amharic copy beside this English one without touching components.
 *
 * Brand: the app calls itself "Ethio Sites" (see `brandName`). Strings elsewhere still name the old
 * brand and are flagged for the Amharic pass, not changed here:
 *   - templates/cafePresentationCatalog.ts: "The original Habesha look: …" (Signature design blurb)
 *   - templates/cafe/*: "Powered by Habesha Sites" footer credit on published websites
 */

export const brandName = "Ethio Sites";

export type FieldGuide = {
  /** One short line under the field: what it is and where it shows. */
  help: string;
  /** Shown behind the "?" button: more detail and an example. */
  more: string;
  /** For optional fields: why it is worth filling in. */
  why?: string;
};

type TypeKey = "restaurant" | "cafe-bakery" | "personal" | "e-commerce";

export const guidance = {
  actions: {
    editWebsite: "Edit website",
    moreAboutField: (label: string) => `More about ${label}`,
    optional: "optional",
  },

  wizard: {
    progressLabel: "Setup progress",
    progress: ["Welcome", "Your business", "Website address", "Design & review"],
    stepOf: (step: number, total: number, title: string) => `Step ${step} of ${total} · ${title}`,
    welcomeLead: "In three short steps you’ll have a private draft website you can start editing straight away. Nothing goes online until you publish.",
    businessIntro: "This is what visitors will read about you. Everything here can be changed later in the editor.",
    fields: {
      businessName: {
        help: "Shown at the top of your website and in Google results.",
        more: "Use the name customers know you by, the one on your sign or menu. Example: Buna House Café.",
      },
      description: {
        help: "A sentence or two about what makes you special. It appears on your homepage and when your link is shared.",
        more: "Say what you offer and what it feels like to visit. Example: “Freshly roasted Ethiopian coffee and homemade pastries in a cosy corner of Bole.”",
      },
      phone: {
        help: "Visitors can tap it to call you from their phone.",
        more: "Shown in your website’s contact section and footer. Example: +251 91 123 4567.",
        why: "Many customers would rather call than type a message.",
      },
      email: {
        help: "Shown on your website so customers can write to you.",
        more: "Use an address you check often. It can be different from the email you sign in with. Example: hello@bunahouse.et.",
        why: "Useful for bookings, catering requests and suppliers.",
      },
      address: {
        help: "Where customers can find you. Shown in the visit or contact section.",
        more: "Write it the way you would give directions. Example: Bole Road, near Edna Mall, Addis Ababa.",
        why: "Helps new customers find you, and helps you show up in local searches.",
      },
      slug: {
        help: "The link people type or tap to open your website.",
        more: "Use lowercase letters, numbers and dashes. Keep it short and close to your business name. Example: buna-house. It can’t be changed after your website is created, so links you share keep working.",
      },
    } satisfies Record<string, FieldGuide>,
    websiteType: {
      intro: "The website type decides which designs and which prices you get. It is set once for your whole account.",
      permanent: "You can’t change it later, so pick the one that fits your business best.",
      help: "Not sure? Pick Restaurant if you serve full meals, Café & Bakery for coffee, drinks, pastries or light food, Personal for a portfolio or personal brand, and E-commerce if you mainly sell products online.",
      helpTitle: "Which type should I choose?",
    },
    designs: {
      title: "Choose how your website looks",
      intro: "Each design is the look of your website: its colours, fonts and layout. Open a design to preview it.",
      later: "Your text, menu and photos can all be changed after you create your website, and you can switch to another design of the same type later.",
    },
    review: {
      intro: "Check your details, then create your draft. It stays private until you publish, and you can start editing right away.",
      lockTitle: (type: string) => `Your account will be a ${type} account`,
      lockIntro: (type: string) => `Creating this website sets your account’s type to ${type}.`,
      lockedHeading: "Can’t be changed later",
      locked: (type: string) => [
        `The website type for every website on this account (${type})`,
        `The designs you can choose from (${type} designs)`,
        `The prices you pay (${type} plans)`,
      ],
      notLockedHeading: "You can still change",
      notLocked: ["Your business name and description", "All text, menus, products and photos", "Your design, to any other design of the same type"],
      unsure: "Not sure? Go back and look at the other types, or ask us through Support before you continue.",
      checkbox: (type: string) => `I understand my account will be a ${type} account and this can’t be changed later.`,
      confirmRequired: (type: string) => `Tick the box to confirm your account will be a ${type} account before creating your website.`,
    },
    confirmDialog: {
      title: (type: string) => `Create a ${type} account?`,
      body: (from: string, to: string) => `You changed the website type from ${from} to ${to}. After you create this website, every website on your account will use ${to} designs and prices, and you won’t be able to switch back.`,
      confirm: (type: string) => `Yes, create a ${type} website`,
      cancel: "Go back and check",
    },
    create: "Create my website draft",
    creating: "Creating your draft…",
    /** The focused setup's header: no portal menu, only help and sign-out. */
    header: {
      needHelp: "Need help?",
      helpTitle: "Help with your setup",
      helpSaved: "Your answers are saved as you go, so you can sign out and finish later.",
      showGuide: "Show the step-by-step guide",
      contactSupport: "Message our support team",
      contactSupportHint: "Opens in a new tab.",
      signOut: "Sign out",
      cancel: "Cancel",
      savingBeforeSignOut: "Saving your answers…",
    },
    description: {
      count: (count: number) => `${count} ${count === 1 ? "character" : "characters"}`,
      tip: "A good description is one or two sentences (about 80 to 250 characters): what you offer, and what makes you different.",
    },
  },

  /**
   * The creation wizard's walkthrough: one card at a time, attached to the field it explains.
   * Examples are matched to the website type the customer picked.
   */
  wizardGuide: {
    label: "Setup guide",
    stepOf: (step: number, total: number) => `Guide · step ${step} of ${total}`,
    back: "Back",
    next: "Next",
    continue: "Continue",
    hide: "Hide guide",
    show: "Show guide",
    whyLabel: "Why it matters",
    whereLabel: "Where it shows",
    exampleLabel: "Example",
    useExample: "Use this example",
    exampleUsed: "Example added. Change any words you like.",
    examplesTitle: "Tap an example to start from it, then make it your own:",
    useSuggestion: "Use this address",
    suggestionLabel: "Suggested from your business name",
    recommended: {
      "cafe-bakery": "Popular for cafés",
      restaurant: "Popular for restaurants",
      personal: "Popular for personal websites",
      "e-commerce": "Popular for online shops",
    } satisfies Record<TypeKey, string>,
    steps: {
      "business-name": {
        title: "Start with your business name",
        body: "Write the name customers know you by, exactly as it appears on your sign, menu or business card.",
        why: "It’s the first thing visitors read, and how people find you on Google.",
        where: "At the top of your website, in the browser tab and in Google results.",
        example: {
          "cafe-bakery": "Buna House Café",
          restaurant: "Habesha Kitchen",
          personal: "Selam Tesfaye Photography",
          "e-commerce": "Adey Handmade Crafts",
        } satisfies Record<TypeKey, string>,
      },
      "website-type": {
        title: "Pick your website type",
        body: "Choose the card that sounds most like you:",
        questions: {
          restaurant: "Do you serve full meals, lunch or dinner? Choose Restaurant.",
          "cafe-bakery": "Mostly coffee, tea, juice, pastries or light food? Choose Café & Bakery.",
          personal: "Showing your work, your services or yourself? Choose Personal.",
          "e-commerce": "Mainly selling products online? Choose E-commerce.",
        } satisfies Record<TypeKey, string>,
        why: "The type decides which designs and prices you get. It’s set once for your whole account and can’t be changed later.",
        where: "It decides the sections your website starts with, such as a menu for food businesses or a gallery for personal websites.",
      },
      description: {
        title: "Describe your business in a sentence or two",
        body: "Say what you offer and what makes you special. Short and friendly works best.",
        why: "It tells visitors in a few seconds whether you’re what they are looking for.",
        where: "On your homepage under your name, and in the preview when someone shares your link.",
        examples: {
          "cafe-bakery": [
            "Freshly roasted Ethiopian coffee, warm pastries and a quiet corner to work or catch up with friends.",
            "Our family bakery bakes bread, cakes and dabo every morning, with traditional coffee ceremonies on weekends.",
            "Specialty coffee from Sidamo and Yirgacheffe, brewed to order, with homemade cakes and light lunches.",
          ],
          restaurant: [
            "Traditional Ethiopian dishes made from family recipes, served on fresh injera in a warm, welcoming dining room.",
            "From doro wat to tibs and fasting platters, we cook every dish fresh for lunch, dinner and celebrations.",
            "A relaxed restaurant for families and friends, with Ethiopian favourites, grills and a full coffee ceremony.",
          ],
          personal: [
            "Wedding, portrait and event photographer in Addis Ababa, capturing natural moments you will want to keep.",
            "Graphic designer helping small businesses with logos, menus and social media designs that get noticed.",
            "Certified English tutor offering one-to-one and small group lessons for students and professionals.",
          ],
          "e-commerce": [
            "Handmade baskets, scarves and jewellery from Ethiopian artisans, delivered across Addis Ababa.",
            "Quality Ethiopian coffee beans, roasted weekly and delivered to your door or office.",
            "Everyday clothing in traditional fabrics, made in small batches by local tailors.",
          ],
        } satisfies Record<TypeKey, readonly string[]>,
      },
      contact: {
        title: "Add how customers can reach you",
        body: "Phone, email and address are optional, but each one you add is a way for a customer to contact or visit you.",
        why: "Most visitors want to call, message or find you. A phone number lets them call in one tap from their phone.",
        where: "In your website’s contact section and footer.",
        example: {
          "cafe-bakery": "+251 91 123 4567 · hello@bunahouse.et · Bole Road, near Edna Mall, Addis Ababa",
          restaurant: "+251 91 123 4567 · bookings@habeshakitchen.et · Piassa, Churchill Avenue, Addis Ababa",
          personal: "+251 91 123 4567 · selam@example.com · Kazanchis, Addis Ababa",
          "e-commerce": "+251 91 123 4567 · orders@adeycrafts.et · Merkato, Addis Ababa",
        } satisfies Record<TypeKey, string>,
      },
      address: {
        title: "Choose your website address",
        body: "This becomes your website’s link. Keep it short, close to your business name, and easy to say out loud.",
        why: "It’s the link you will share on social media, WhatsApp, business cards and menus.",
        where: "In the browser’s address bar, as /site/ followed by what you type here.",
        rules: "Use lowercase letters, numbers and single dashes, no spaces. If it’s taken, try adding your area or what you do, for example buna-house-bole. It can’t be changed after your website is created.",
      },
      design: {
        title: "Choose a design",
        body: "Each design is a different look for the same content. Tap Preview to open a design in a new tab and scroll through it, then come back and tap the card you like.",
        why: "The design sets your colours, fonts and layout. You can switch to another design of the same type later, so don’t worry about getting it perfect.",
        where: "Your whole website. Previews open in a new tab, so your answers here stay as they are.",
      },
      confirm: {
        title: "Confirm your account type",
        body: "Read what stays fixed and what you can still change, then tick the box.",
        why: "This is the one choice that can’t be undone: every website on this account will use this type’s designs and prices.",
        where: "It applies to your whole account, not only this website.",
      },
      create: {
        title: "Create your draft",
        body: "Press Create my website draft. Your website stays private until you publish it.",
        why: "You go straight to the editor, where a short tour shows you how to change text and photos.",
        where: "Your draft opens in the editor. Nothing goes online yet.",
      },
    },
  },

  /** Image limits on a free (unpaid) draft. The numbers come from FREE_DRAFT_MEDIA_LIMITS in the contracts. */
  freePlan: {
    imageTooLarge: (mb: number) => `On the free plan each image can be up to ${mb} MB. Try a smaller photo (most phones can share a smaller copy), or choose a plan for larger images.`,
    imageLimit: (count: number) => `You’ve used all ${count} images included in the free plan. Remove one you no longer use, or choose a plan to add more.`,
    storageLimit: (mb: number) => `You’ve used the ${mb} MB of image space included in the free plan. Remove images you no longer use, or choose a plan for more space.`,
    seePlans: "See plans",
    seePlansHint: "Opens in a new tab, so you won’t lose your changes.",
  },

  dashboard: {
    publishWhenReadyTitle: (name: string) => `Publish ${name} when you’re ready`,
    publishWhenReadyText: "Keep editing for free. When you’re happy with it, choose a plan to put your website online.",
    publishWhenReadyAction: "See plans",
    limitSoft: (limit: number) => `Your plan includes ${limit === 1 ? "1 website" : `${limit} websites`}. Upgrade to add more.`,
  },

  tour: {
    help: "Help",
    start: "Take the tour",
    restart: "Restart tour",
    skip: "Skip tour",
    back: "Back",
    next: "Next",
    finish: "Finish",
    stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
    dialogLabel: "Editor tour",
    steps: {
      sections: { title: "Your website’s sections", body: "Your website is made of sections, like the welcome area, menu, story and gallery. Pick one here to edit it." },
      text: { title: "Change any text", body: "Type straight into the fields in this panel. The preview updates as you type, so you see exactly what visitors will see." },
      photos: { title: "Add or replace photos", body: "Tap a photo to replace it, or open the image library to upload your own. JPEG, PNG and WebP photos work best." },
      preview: { title: "Check phone and desktop", body: "Switch the preview between phone and desktop. Most of your visitors will be on a phone, so check it there too." },
      save: { title: "Save your draft", body: "Your changes are kept here until you save. Saving keeps your draft private; nothing goes online yet." },
      publish: { title: "Going live", body: "When you’re happy, publish to put your website online. Publishing needs a plan (choose one in Plans & Billing), and new websites may be checked by our team before they go live." },
      help: { title: "Help is always here", body: "Open this button any time to take the tour again." },
    },
  },
} as const;

export type GuidanceTypeKey = TypeKey;
