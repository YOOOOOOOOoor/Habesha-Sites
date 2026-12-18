import type { PersonalWebsiteContentV1, SharedMediaReference } from "@habesha/contracts";
import type { PublicRendererContext } from "../../rendererRegistry";
import { portfolioProjectPath } from "../portfolioProjectRoutes";
import { isStudioSectionHidden, readStudioSettings } from "../../studioSettings";

/** The Portfolio's bundled demo imagery, used when a section has no image of its own. */
export const portfolioImages = {
  hero: { url: "/assets/personal-portfolio-hero.webp", alt: "Laptop showing a code editor on a developer’s desk" },
  about: { url: "/assets/personal-portfolio-about.webp", alt: "Minimal interior workspace with a desk and laptop" },
  projects: [
    { url: "/assets/personal-portfolio-field-notes.webp", alt: "Laptop, notebook, and keyboard arranged on a clean desk" },
    { url: "/assets/personal-portfolio-brightpath.webp", alt: "Photo editing workspace with a laptop, tablet, and mouse" },
    { url: "/assets/personal-portfolio-civic-map.webp", alt: "Minimal modern home office with a laptop and wooden desk" },
  ],
};

type PersonalImage = { url: string; alt?: string; caption?: string };

/** Template placeholders (and missing images) fall back to the bundled demo imagery. */
export function isTemplateImage(source?: PersonalImage) {
  return !source?.url || source.url.startsWith("/assets/personal-") || source.url.startsWith("/assets/portfolio-");
}

export type PortfolioProjectData = NonNullable<PersonalWebsiteContentV1["modules"]["portfolio"]>["projects"][number];

/** Everything the Portfolio views need, derived once from the renderer context. */
export function createPortfolioModel(context: PublicRendererContext) {
  const content = context.content as PersonalWebsiteContentV1;
  const modules = content.modules;
  const person = modules.personal;
  const siteBase = (() => {
    const path = new URL(context.navigation.path, "https://habesha.invalid").pathname;
    return path.split("/").slice(0, 3).join("/");
  })();
  const navHref = (href: string) => href.startsWith("#") ? siteBase + href
    : href === "/" ? siteBase
      : href.startsWith("/#") ? siteBase + href.slice(1)
        : href.startsWith("/") ? siteBase + href
          : /^(?:https?:|mailto:|tel:|\/\/)/iu.test(href) ? href
            : siteBase + "/" + href.replace(/^\.\//u, "");
  const image = (source?: SharedMediaReference | PersonalImage, fallback?: { url: string; alt: string }) => {
    const selected = source && !isTemplateImage(source) ? source : fallback;
    return selected ? context.media.resolve(selected) : undefined;
  };
  const imageAlt = (source: PersonalImage | undefined, fallback: string) => source && !isTemplateImage(source) ? source.alt || fallback : fallback;
  const projects = modules.portfolio?.projects ?? [];
  /** Featured projects (chosen in the editor) lead the work sequence and fill the pinned rail. */
  const featuredIds = readStudioSettings(content).featured.filter((id) => projects.some((project) => project.id === id));
  const featuredProjects = featuredIds.map((id) => projects.find((project) => project.id === id)!);
  const showcase = [...featuredProjects, ...projects.filter((project) => !featuredIds.includes(project.id))];
  const projectImage = (project: PortfolioProjectData, index: number) => {
    const fallback = portfolioImages.projects[index];
    return { src: image(project.image, fallback), alt: imageAlt(project.image, fallback?.alt || project.title) };
  };
  return {
    content,
    person,
    projects,
    showcase,
    pinned: (featuredProjects.length ? featuredProjects : projects).slice(0, 3),
    /** Sections the owner switched off in the editor; their content is kept. */
    shown: (key: string) => !isStudioSectionHidden(content, key),
    skills: modules.skills?.items ?? [],
    experience: modules.experience?.items ?? [],
    education: modules.education?.items ?? [],
    testimonials: modules.testimonials?.items ?? [],
    profession: person?.profession ?? content.identity.tagline ?? "Independent professional",
    /** Editor and gallery previews show gentle prompts for empty sections; published sites hide them. */
    preview: context.mode === "preview",
    siteBase,
    navHref,
    image,
    imageAlt,
    projectImage,
    projectHref: (project: PortfolioProjectData) => navHref(portfolioProjectPath(project.id)),
  };
}
export type PortfolioModel = ReturnType<typeof createPortfolioModel>;

/** A project link that leaves the site (a live product, a repository); anchors such as "#contact" are not. */
export function externalProjectUrl(href: string | undefined): string | undefined {
  const value = href?.trim();
  return value && /^https?:\/\//iu.test(value) ? value : undefined;
}

/** A short, readable host for an external link ("brightpath.example"). */
export function displayHost(url: string): string {
  try { return new URL(url).host.replace(/^www\./u, ""); } catch { return url; }
}

/** Splits free text into paragraphs on blank lines, keeping single line breaks inside a paragraph. */
export function paragraphs(text: string | undefined): string[] {
  return (text ?? "").split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean);
}

export const proficiencyLevels = { familiar: 1, working: 2, advanced: 3, expert: 4 } as const;
export const proficiencyLabels = { familiar: "Familiar", working: "Working knowledge", advanced: "Advanced", expert: "Expert" } as const;

export const pad = (value: number) => String(value).padStart(2, "0");

/** "Category · Year", or whichever of the two exists. */
export function projectKicker(project: PortfolioProjectData): string | undefined {
  const parts = [project.category, project.year].map((part) => part?.trim()).filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}
