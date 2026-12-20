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
