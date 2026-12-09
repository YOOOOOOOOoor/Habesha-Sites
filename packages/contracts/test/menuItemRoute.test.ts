import assert from "node:assert/strict";
import test from "node:test";
import { createMenuItemRouteKey, parseMenuItemRouteKey } from "../src/menuItemRoute.js";

test("menu item URLs use separate category and item path segments", () => {
  const route = createMenuItemRouteKey("signature-coffee-ceremony", "traditional-jebena-buna");
  assert.equal(route, "signature-coffee-ceremony/traditional-jebena-buna");
  assert.deepEqual(parseMenuItemRouteKey(route), ["signature-coffee-ceremony", "traditional-jebena-buna"]);
  assert.doesNotMatch(route, /[\[\]{}]/u);
});

test("menu item route parser remains compatible with existing tuple URLs", () => {
  const legacyRoute = "%5B%22signature-coffee-ceremony%22%2C%22traditional-jebena-buna%22%5D";
  assert.deepEqual(parseMenuItemRouteKey(legacyRoute), ["signature-coffee-ceremony", "traditional-jebena-buna"]);
});
