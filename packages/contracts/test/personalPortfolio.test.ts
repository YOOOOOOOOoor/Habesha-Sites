import assert from "node:assert/strict";
import { test } from "node:test";
import { PersonalPortfolioProjectSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema, createInitialPersonalWebsiteContent } from "../src/index.js";

const personal = () => structuredClone(createInitialPersonalWebsiteContent("personal-portfolio"));

test("existing Personal portfolio projects keep parsing unchanged", () => {
  const content = personal();
  const parsed = PersonalWebsiteContentV1Schema.parse(content);
  assert.deepEqual(parsed.modules.portfolio, content.modules.portfolio);
  assert.ok((parsed.modules.portfolio?.projects.length ?? 0) > 0);
});

test("Personal portfolio projects accept the optional case-study fields", () => {
  const content = personal();
  content.modules.portfolio!.projects[0] = {
    ...content.modules.portfolio!.projects[0]!,
    category: "Research tool", year: "2024", role: "Lead designer",
    technologies: ["Figma", "React"], body: "Background.\n\nMore background.",
    challenge: "What was hard.", solution: "What was done.",
    gallery: [{ url: "/assets/personal-portfolio-hero.webp", alt: "Screen", caption: "Home screen" }],
  };
  const parsed = PersonalWebsiteContentV1Schema.parse(content);
  assert.deepEqual(parsed.modules.portfolio?.projects[0]?.technologies, ["Figma", "React"]);
  assert.equal(parsed.modules.portfolio?.projects[0]?.gallery?.length, 1);
});

test("Personal portfolio project fields stay strict and bounded", () => {
  assert.equal(PersonalPortfolioProjectSchema.safeParse({ id: "a", title: "A", unknown: true }).success, false);
  assert.equal(PersonalPortfolioProjectSchema.safeParse({ id: "a", title: "A", technologies: [""] }).success, false);
  assert.equal(PersonalPortfolioProjectSchema.safeParse({ id: "a", title: "A", technologies: Array.from({ length: 31 }, (_, index) => `t${index}`) }).success, false);
  assert.equal(PersonalPortfolioProjectSchema.safeParse({ id: "a", title: "A", gallery: Array.from({ length: 25 }, () => ({ url: "/a.webp" })) }).success, false);
});

test("the shared content family does not gain the Personal project fields", () => {
  const shared = { ...personal(), schema: { family: "shared", version: 1 } } as Record<string, unknown> & { modules: Record<string, unknown> };
  const modules = shared.modules as { portfolio: { projects: Array<Record<string, unknown>> } };
  delete (shared.modules as Record<string, unknown>).skills;
  delete (shared.modules as Record<string, unknown>).experience;
  delete (shared.modules as Record<string, unknown>).education;
  delete (shared.modules as Record<string, unknown>).personal;
  modules.portfolio.projects[0] = { ...modules.portfolio.projects[0], year: "2024" };
  assert.equal(SharedWebsiteContentV1Schema.safeParse(shared).success, false);
});
