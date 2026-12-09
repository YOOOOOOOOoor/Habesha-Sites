import assert from "node:assert/strict";
import test from "node:test";
import { handleMarketingAnchorClick } from "./marketingNavigation";

class FakeElement {
  closest() { return anchor; }
}

const anchor = { href: "https://example.test/?campaign=home#features", target: "", hasAttribute: () => false } as unknown as HTMLAnchorElement;
function setup(reducedMotion = false) {
  const options: ScrollIntoViewOptions[] = [];
  const section = { scrollIntoView: (value: ScrollIntoViewOptions) => options.push(value) } as unknown as HTMLElement;
  const documentRef = { defaultView: { Element: FakeElement }, getElementById: (id: string) => id === "features" ? section : null } as unknown as Document;
  const windowRef = { location: { href: "https://example.test/?campaign=home", origin: "https://example.test", pathname: "/", search: "?campaign=home" }, matchMedia: () => ({ matches: reducedMotion }) } as unknown as Window;
  let prevented = false;
  const event = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: new FakeElement(), preventDefault: () => { prevented = true; } } as unknown as MouseEvent;
  return { documentRef, windowRef, event, options, wasPrevented: () => prevented };
}

test("marketing in-page navigation prevents hash changes and scrolls smoothly", () => {
  const state = setup();
  handleMarketingAnchorClick(state.event, state.documentRef, state.windowRef);
  assert.equal(state.wasPrevented(), true);
  assert.deepEqual(state.options, [{ behavior: "smooth", block: "start" }]);
});

test("marketing in-page navigation avoids animation when reduced motion is preferred", () => {
  const state = setup(true);
  handleMarketingAnchorClick(state.event, state.documentRef, state.windowRef);
  assert.deepEqual(state.options, [{ behavior: "auto", block: "start" }]);
});
