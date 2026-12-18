import type { PersonalPortfolioProject, PersonalWebsiteContentV1 } from "@habesha/contracts";

/** Project detail pages of The Portfolio live at `<site>/projects/<project id>`. */
export const PORTFOLIO_RENDERER_KEY = "personal-portfolio";

export interface PortfolioProjectSelection {
  project: PersonalPortfolioProject;
  index: number;
}

/** The site-relative path of a project's detail page, with the id encoded as one path segment. */
export function portfolioProjectPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

/**
 * Finds the project a site-relative path points at. Accepts decoded (`/projects/field notes`) or
 * encoded (`/projects/field%20notes`) paths, with or without a trailing slash.
 */
export function findPortfolioProject(content: PersonalWebsiteContentV1, relativePath: string): PortfolioProjectSelection | undefined {
  const match = /^\/projects\/(.+?)\/?$/u.exec(relativePath);
  if (!match?.[1]) return undefined;
  const raw = match[1];
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { /* already decoded */ }
  const projects = content.modules.portfolio?.projects ?? [];
  const index = projects.findIndex((project) => project.id === decoded || project.id === raw);
  return index < 0 ? undefined : { project: projects[index]!, index };
}
