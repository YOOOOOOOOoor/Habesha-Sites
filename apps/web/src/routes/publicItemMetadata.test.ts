import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicItemMetadata } from "./publicItemMetadata.js";

test("product metadata uses the published product name, description, public image, and business name", () => {
  assert.deepEqual(resolvePublicItemMetadata({
    businessName: "Luna Coffee",
    websiteDescription: "The neighborhood coffee shop.",
    item: { name: "Wild Forest Coffee", description: "Whole beans from the Sidama highlands.", imageUrl: "/media/coffee-id", imageAlt: "Coffee beans in a bowl" },
  }), {
    title: "Wild Forest Coffee | Luna Coffee",
    description: "Whole beans from the Sidama highlands.",
    imageUrl: "/media/coffee-id",
    imageAlt: "Coffee beans in a bowl",
  });
});

test("missing optional product description and image use factual fallbacks without throwing", () => {
  assert.deepEqual(resolvePublicItemMetadata({
    businessName: "Luna Coffee",
    websiteDescription: "Coffee roasted in Addis Ababa.",
    item: { name: "House Blend", description: "   ", fallbackDescription: "  ", imageUrl: "  " },
  }), { title: "House Blend | Luna Coffee", description: "Coffee roasted in Addis Ababa." });
});

test("menu metadata falls back to the published category when item details are absent", () => {
  assert.deepEqual(resolvePublicItemMetadata({
    businessName: "Luna Coffee",
    websiteDescription: "",
    item: { name: "Doro Wat", categoryName: "Lunch" },
  }), { title: "Doro Wat | Luna Coffee", description: "Doro Wat on the Lunch menu at Luna Coffee." });
});

test("long item metadata stays within concise title and description lengths", () => {
  const result = resolvePublicItemMetadata({
    businessName: "A very long business name that exceeds normal display length",
    websiteDescription: "",
    item: { name: "A product name ".repeat(20), description: "A detailed description. ".repeat(20) },
  });
  assert.ok(result.title.length <= 70);
  assert.ok(result.description.length <= 200);
});
