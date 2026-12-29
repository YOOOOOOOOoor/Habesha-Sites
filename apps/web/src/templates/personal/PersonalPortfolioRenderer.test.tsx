import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialPersonalWebsiteContent, PersonalWebsiteContentV1Schema, type PersonalWebsiteContentV1 } from "@habesha/contracts";
import { builtInTemplateCatalog } from "../catalog";
import type { PublicRendererContext } from "../rendererRegistry";
import { PersonalPortfolioRenderer } from "./PersonalPortfolioRenderer";
import { PersonalBrandRenderer } from "./PersonalBrandRenderer";
import { findPortfolioProject, portfolioProjectPath } from "./portfolioProjectRoutes";

const base = "/site/maya";

function makeContext(content: PersonalWebsiteContentV1, path = "/", templateId = "personal-portfolio", mode: "preview" | "published" = "published"): PublicRendererContext {
  const template = builtInTemplateCatalog.find((entry) => entry.id === templateId)!;
  const personalProject = path.startsWith("/projects/") ? findPortfolioProject(content, path) : undefined;
  return {
    template, content, designConfiguration: template.defaultDesign, mode, actions: {},
    ...(personalProject ? { personalProject } : {}),
    media: { resolve: (source) => typeof source === "string" ? source : source.url },
    navigation: { path: `${base}${path === "/" ? "" : path}`, navigate: () => undefined },
  };
}
const render = (content: PersonalWebsiteContentV1, path = "/", mode: "preview" | "published" = "published") =>
  renderToStaticMarkup(createElement(PersonalPortfolioRenderer, { context: makeContext(content, path, "personal-portfolio", mode) }));
const defaults = () => createInitialPersonalWebsiteContent("personal-portfolio");

test("the Graphite Relief home page renders the existing portfolio content", () => {
  const content = defaults();
  const markup = render(content);
  assert.match(markup, /data-template-renderer="personal-portfolio"/u);
  assert.match(markup, /class="personal-portfolio public-marketing ppr"/u);
  for (const id of ["top", "work", "about", "skills", "experience", "contact"]) assert.match(markup, new RegExp(`id="${id}"`, "u"), id);
  assert.match(markup, new RegExp(content.identity.name, "u"));
  for (const project of content.modules.portfolio!.projects) {
    assert.ok(markup.includes(project.title.replace("&", "&amp;")), project.title);
    assert.ok(markup.includes(`href="${base}${portfolioProjectPath(project.id)}"`), `${project.title} links to its page`);
  }
  // Template anchors such as "#contact" are not external, so no "Live site" link appears.
  assert.doesNotMatch(markup, /Live site/u);
  // Saved testimonials are paused, so stored quotes are not shown on the page.
  assert.doesNotMatch(markup, /Jonas Alemu/u);
  assert.match(markup, /Addis Ababa University/u);
});

test("empty modules collapse on published sites instead of rendering empty sections", () => {
  const content = defaults();
  content.modules.skills = { version: 1, items: [] };
  content.modules.experience = { version: 1, items: [] };
  content.modules.education = { version: 1, items: [] };
  content.modules.testimonials = { version: 1, items: [] };
  const markup = render(content);
  assert.doesNotMatch(markup, /id="skills"/u);
  assert.doesNotMatch(markup, /id="experience"/u);
  assert.doesNotMatch(markup, /ppr-quote/u);
  // The editor preview keeps a gentle prompt for the empty skills list.
  assert.match(render(content, "/", "preview"), /Add skills and tools/u);
});

test("projects beyond the sixth drop into the compact index and external links show Live site", () => {
  const content = defaults();
  const projects = content.modules.portfolio!.projects;
  for (let index = projects.length; index < 8; index += 1) projects.push({ id: `extra-${index}`, title: `Extra ${index}` });
  projects[0]!.href = "https://field-notes.example/";
  const markup = render(content);
  assert.equal(markup.match(/class="ppr-index-card"/gu)?.length, 2);
  assert.match(markup, /href="https:\/\/field-notes\.example\/"[^>]*target="_blank"/u);
});

test("a project page renders its optional details, gallery and neighbours", () => {
  const content = defaults();
  const project = content.modules.portfolio!.projects[1]!;
  Object.assign(project, {
    category: "Product design", year: "2025", role: "Lead designer", technologies: ["Figma", "React"],
    body: "First paragraph.\n\nSecond paragraph.", challenge: "Families were lost.", solution: "A guided path.",
    gallery: [{ url: "/media/one.webp", alt: "Screen one", caption: "Onboarding" }],
    href: "https://brightpath.example",
  });
  assert.ok(PersonalWebsiteContentV1Schema.safeParse(content).success);
  const markup = render(content, `/projects/${project.id}`);
  assert.match(markup, /data-portfolio-project="brightpath"/u);
  assert.match(markup, /<h1[^>]*>Brightpath Learning<\/h1>/u);
  assert.ok(markup.includes(`Project 2 of ${content.modules.portfolio!.projects.length}`));
  for (const text of ["Product design", "2025", "Lead designer", "Figma", "Second paragraph.", "Families were lost.", "A guided path.", "Onboarding", "brightpath.example"]) assert.ok(markup.includes(text), text);
  assert.ok(markup.includes(`href="${base}${portfolioProjectPath("field-notes")}"`), "previous project");
  assert.ok(markup.includes(`href="${base}${portfolioProjectPath("civic-map")}"`), "next project");
  assert.ok(markup.includes(`href="${base}#work"`), "back to all projects");
});

test("a project page with only the original fields still renders cleanly", () => {
  const content = defaults();
  const markup = render(content, "/projects/field-notes");
  assert.match(markup, /Field Notes/u);
  assert.doesNotMatch(markup, /ppr-facts|ppr-gallery|Challenge|Visit live site/u);
});

test("project routes resolve encoded ids and ignore unknown ones", () => {
  const content = defaults();
  content.modules.portfolio!.projects.push({ id: "café notes", title: "Café notes" });
  assert.equal(portfolioProjectPath("café notes"), "/projects/caf%C3%A9%20notes");
  assert.equal(findPortfolioProject(content, "/projects/caf%C3%A9%20notes")?.project.title, "Café notes");
  assert.equal(findPortfolioProject(content, "/projects/civic-map/")?.index, 2);
  assert.equal(findPortfolioProject(content, "/projects/missing"), undefined);
  assert.equal(findPortfolioProject(content, "/about"), undefined);
});

test("custom pages still render inside the portfolio shell", () => {
  const content = defaults();
  content.pages.push({ id: "notes", title: "Notes", path: "/notes", content: "Hello there." });
  const template = builtInTemplateCatalog.find((entry) => entry.id === "personal-portfolio")!;
  const markup = renderToStaticMarkup(createElement(PersonalPortfolioRenderer, { context: { ...makeContext(content, "/notes"), template, personalPage: content.pages[1] } }));
  assert.match(markup, /data-personal-page="\/notes"/u);
  assert.match(markup, /Hello there\./u);
});

test("The Personal Brand keeps its own renderer and markup", () => {
  const content = createInitialPersonalWebsiteContent("personal-brand");
  const markup = renderToStaticMarkup(createElement(PersonalBrandRenderer, { context: makeContext(content, "/", "personal-brand") }));
  assert.doesNotMatch(markup, /\bppr\b|ppr-/u);
  assert.match(markup, /personal-brand/u);
});

test("palettes keep a readable accent: deep primaries hand text duty to their brighter accent", () => {
  const withPalette = (palette: Record<string, string>) => {
    const content = defaults();
    content.modules.personal = { ...content.modules.personal!, appearance: { palette } } as never;
    return render(content);
  };
  const graphite = withPalette({ primary: "#F28A3C", accent: "#5DB8E8", background: "#2E3033", surface: "#33363A", text: "#ECEAE5", mutedText: "#A3A6A8", border: "#3A3D41" });
  assert.match(graphite, /--pp-accent:#F28A3C/u);
  assert.match(graphite, /--ppr-signal:#5DB8E8/u);
  const ochre = withPalette({ primary: "#355D50", accent: "#D08B42", background: "#151915", surface: "#202721", text: "#F1F0E9", mutedText: "#A7AEA6", border: "#39443B" });
  assert.match(ochre, /--pp-accent:#D08B42/u);
  assert.doesNotMatch(ochre, /--ppr-signal/u);
});
