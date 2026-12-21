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
      required: "Choose a design before creating your website. Tap Preview to see one full size, then tap the card you like.",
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
    /** Short messages under a field that needs fixing (the toast says how many). */
    fieldErrors: {
      websiteType: "Choose the type that fits your business.",
      businessName: "Enter your business name.",
      description: "Write a sentence or two about your business.",
      phone: "Check the phone number. Example: +251 91 123 4567.",
      email: "Check the email address. Example: hello@bunahouse.et.",
      slug: "Choose an available website address.",
    },
    errors: {
      saveFailed: "Your progress could not be saved.",
      loadFailed: "We couldn’t load your saved setup. Please refresh to try again.",
      personalTemplate: "Choose a Personal template before creating your website.",
    },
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
   * The creation wizard's guide: the editor tour's coach marks, one bubble per field. Each bubble says what
   * to do in a line or two, with an example matched to the website type the customer picked.
   */
  wizardGuide: {
    label: "Setup guide",
    count: (step: number, total: number) => `${step} of ${total}`,
    next: "Next",
    continue: "Continue",
    skip: "Skip",
    hide: "Hide guide",
    show: "Show guide",
    useSuggestion: (slug: string) => `Use /site/${slug}`,
    /** Shown (as a toast) when suggestions are asked for before a website type is chosen. */
    needType: "Choose your website type first so we can suggest names and descriptions.",
    recommended: {
      "cafe-bakery": "Popular for cafés",
      restaurant: "Popular for restaurants",
      personal: "Popular for personal websites",
      "e-commerce": "Popular for online shops",
    } satisfies Record<TypeKey, string>,
    steps: {
      welcome: {
        title: "Welcome to Ethio Sites",
        body: "Click here to start. It takes about three minutes, and nothing goes online until you publish.",
      },
      "business-name": {
        title: "What’s your business called?",
        body: "Type the name on your sign, then press Enter. Or tap one and change it:",
        blocked: "Type your business name first, or tap a suggestion.",
        suggestions: {
          "cafe-bakery": ["Buna House Café", "Selam Bakery", "Addis Coffee Corner"],
          restaurant: ["Habesha Kitchen", "Lalibela Restaurant", "Gojo Grill House"],
          personal: ["Selam Tesfaye Photography", "Abel Design Studio", "Hana’s Tutoring"],
          "e-commerce": ["Adey Handmade Crafts", "Merkato Style", "Bunna Beans Shop"],
        } satisfies Record<TypeKey, readonly string[]>,
      },
      "website-type": {
        title: "Start with your website type",
        body: "Tap the card that fits best. It sets your designs, prices and our suggestions, and can’t be changed later.",
        blocked: "Tap the type that fits your business first.",
        questions: {
          restaurant: "Full meals, lunch or dinner: Restaurant",
          "cafe-bakery": "Coffee, pastries or light food: Café & Bakery",
          personal: "Your work, services or yourself: Personal",
          "e-commerce": "Selling products online: E-commerce",
        } satisfies Record<TypeKey, string>,
      },
      description: {
        title: "Describe your business in a sentence or two",
        body: "Say what you offer and what makes you special. Tap an idea to start, then make it yours:",
        blocked: "Write a short description, or tap an example to start from.",
        /** Short chips in the bubble; tapping one puts the full sentence in the field. */
        examples: {
          "cafe-bakery": [
            { label: "Coffee & pastries", text: "Freshly roasted Ethiopian coffee, warm pastries and a quiet corner to work or catch up with friends." },
            { label: "Family bakery", text: "Our family bakery bakes bread, cakes and dabo every morning, with traditional coffee ceremonies on weekends." },
            { label: "Specialty coffee", text: "Specialty coffee from Sidamo and Yirgacheffe, brewed to order, with homemade cakes and light lunches." },
          ],
          restaurant: [
            { label: "Family recipes", text: "Traditional Ethiopian dishes made from family recipes, served on fresh injera in a warm, welcoming dining room." },
            { label: "Doro wat & tibs", text: "From doro wat to tibs and fasting platters, we cook every dish fresh for lunch, dinner and celebrations." },
            { label: "Grill & coffee", text: "A relaxed restaurant for families and friends, with Ethiopian favourites, grills and a full coffee ceremony." },
          ],
          personal: [
            { label: "Photographer", text: "Wedding, portrait and event photographer in Addis Ababa, capturing natural moments you will want to keep." },
            { label: "Designer", text: "Graphic designer helping small businesses with logos, menus and social media designs that get noticed." },
            { label: "Tutor", text: "Certified English tutor in Addis Ababa offering one-to-one and small group lessons for students and professionals." },
          ],
          "e-commerce": [
            { label: "Handmade crafts", text: "Handmade baskets, scarves and jewellery from Ethiopian artisans, delivered across Addis Ababa." },
            { label: "Coffee beans", text: "Quality Ethiopian coffee beans from Sidamo and Guji, roasted weekly and delivered to your door or office." },
            { label: "Habesha clothing", text: "Everyday clothing and habesha kemis in traditional fabrics, made in small batches by local tailors." },
          ],
        } satisfies Record<TypeKey, readonly { label: string; text: string }[]>,
      },
      contact: {
        title: "How can customers reach you?",
        body: "Optional, but worth it: a phone number lets visitors call you in one tap. Example: +251 91 123 4567.",
        blocked: "Check the phone number and email, or clear them to skip.",
      },
      address: {
        title: "Pick your website address",
        body: "This becomes your link, /site/ followed by what you type. Use lowercase letters, numbers and dashes.",
        blocked: "Choose an address that is available first.",
      },
      design: {
        title: "Choose a design",
        body: "Tap Preview to see a design full size in a new tab, then tap the card you like. You can switch later.",
        blocked: "Tap a design card to choose it.",
      },
      confirm: {
        title: "Confirm your account type",
        body: "Read what stays fixed and what you can still change, then tick the box.",
        blocked: "Tick the box to confirm your account type.",
      },
      create: {
        title: "Create your draft",
        body: "Click Create my website draft. You’ll go straight to the editor, and your website stays private until you publish.",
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
