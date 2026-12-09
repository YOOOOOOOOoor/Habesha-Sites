import type { HomepageSectionSettings } from "@habesha/contracts";

/** Maps supported homepage hash destinations to section-manager IDs. */
const destinationSections = {
  "#home": "hero",
  "#features": "features",
  "#how-it-works": "steps",
  "#examples": "templates",
  "#pricing": "pricing",
  "#faq": "faq",
  "#contact": "contact",
} as const;

export function managedHomepageSectionForDestination(destination: string) {
  return Object.hasOwn(destinationSections, destination)
    ? destinationSections[destination as keyof typeof destinationSections]
    : undefined;
}

/** External and non-section routes remain available; hash destinations require a visible target. */
export function isHomepageDestinationAvailable(destination: string, sections: HomepageSectionSettings, sectionsReady = true): boolean {
  const sectionId = managedHomepageSectionForDestination(destination);
  return sectionId === undefined || (sectionsReady && sections.visibility[sectionId]);
}
