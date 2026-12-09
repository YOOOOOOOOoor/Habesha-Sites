import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import type { HomepageContent } from "@habesha/contracts";
import type { GeneratedTemplate } from "@habesha/contracts";
import { listCafePresentationTemplates } from "@/templates/registry";
import { CafeDemoTemplateGrid } from "./CafeDemoTemplateGrid";
import { GENERATED_TEMPLATE_PREVIEW_CONFIG } from "@/templates/templatePreview";

const generatedTemplate = (overrides: Partial<GeneratedTemplate> = {}): GeneratedTemplate => ({
  templateId: "generated-demo-roastery",
  displayName: "Demo Roastery",
  description: "Generated sample design",
  category: "cafe-bakery",
  designConfig: GENERATED_TEMPLATE_PREVIEW_CONFIG,
  configSchemaVersion: 1,
  compatibility: { templateId: "cafe", templateVersion: "3", supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "custom"] },
  status: "draft",
  isVisible: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

test("homepage demo template grid renders all registry designs as real selectable previews",()=>{
  let selected:HomepageContent["demo"]["templateId"]="modern-editorial";
  const html=renderToStaticMarkup(createElement(CafeDemoTemplateGrid,{selectedTemplateId:selected,onSelect:(id)=>{selected=id;}}));
  assert.match(html,/grid-cols-1.*sm:grid-cols-2.*lg:grid-cols-3/u);
  for(const template of listCafePresentationTemplates()){
    assert.match(html,new RegExp(`data-template-id="${template.id}"`,"u"));
    assert.match(html,new RegExp(`data-template-thumbnail="${template.id}"`,"u"));
    assert.ok(html.includes(template.name));
    assert.ok(html.includes(template.description));
  }
  assert.equal((html.match(/aria-pressed="true"/gu)??[]).length,1);
  assert.match(html,/Jebena Buna/u);
  assert.match(html,/cafe-design--modern-editorial/u);
});

test("selecting a card changes only the draft selection callback",()=>{
  let draft:HomepageContent["demo"]["templateId"]="modern-editorial";const saved:HomepageContent["demo"]["templateId"]="modern-editorial";
  const grid=CafeDemoTemplateGrid({selectedTemplateId:"modern-editorial",onSelect:(id)=>{draft=id;}});
  const flatten=(value:unknown):Array<{props:Record<string,unknown>}>=>Array.isArray(value)?value.flatMap(flatten):value&&typeof value==="object"&&"props" in value?[value as {props:Record<string,unknown>}]:[];
  const cards=flatten(grid.props.children);
  const heritage=cards.find(card=>card.props["data-template-id"]==="cafe-heritage");assert.ok(heritage);
  const children=heritage.props.children as Array<{props:{onClick:()=>void}}>;
  children[2]!.props.onClick();
  assert.equal(draft,"cafe-heritage");
  assert.equal(saved,"modern-editorial");
});

test("generated demo cards use saved configuration while hidden and archived templates are excluded",()=>{
  const visible = generatedTemplate();
  const hidden = generatedTemplate({ templateId: "generated-hidden-roastery", isVisible: false });
  const archived = generatedTemplate({ templateId: "generated-archived-roastery", status: "archived" });
  const html = renderToStaticMarkup(createElement(CafeDemoTemplateGrid, {
    selectedTemplateId: "modern-editorial",
    selectedGeneratedTemplateId: visible.templateId,
    generatedTemplates: [visible, hidden, archived],
    onSelect: () => undefined,
    onSelectGenerated: () => undefined,
  }));
  assert.equal((html.match(/data-template-id="/gu) ?? []).length, 4);
  assert.match(html, /data-generated-template-id="generated-demo-roastery"/u);
  assert.match(html, /Generated sample design/u);
  assert.match(html, /data-generated-template-thumbnail="generated-demo-roastery"/u);
  assert.match(html, /data-global-spacing="comfortable"/u);
  assert.match(html, /--cafe-gen-primary:#176b4e/u);
  assert.equal((html.match(/aria-pressed="true"/gu) ?? []).length, 1, "the generated selection clears the built-in active state");
  assert.doesNotMatch(html, /generated-hidden-roastery|generated-archived-roastery/u);
});

test("hidden built-in demonstrations are not offered for a new homepage selection", () => {
  const visibleBuiltInIds = new Set(["modern-editorial", "minimal-cafe", "artisan-roastery", "contemporary-bistro", "ethiopian-heritage"]);
  const html = renderToStaticMarkup(createElement(CafeDemoTemplateGrid, { selectedTemplateId: "modern-editorial", visibleBuiltInIds, onSelect: () => undefined }));
  assert.doesNotMatch(html, /data-template-id="premium-coffee"|Noir/u);
  assert.match(html, /data-template-id="modern-editorial"/u);
});

test("generated designs remain preview-only when no selection callback is provided",()=>{
  const template = generatedTemplate();
  const html = renderToStaticMarkup(createElement(CafeDemoTemplateGrid, {
    selectedTemplateId: "modern-editorial",
    generatedTemplates: [template],
    onSelect: () => undefined,
  }));
  assert.doesNotMatch(html, /AI generated|AI-generated/u);
  assert.match(html, /draft demo/u);
  assert.match(html, /disabled=""/u);
});
