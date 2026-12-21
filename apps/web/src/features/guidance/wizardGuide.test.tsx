import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { guidance } from "@/content/guidance";
import { saveCustomerGuideProgress } from "@/features/customer/customerApi";
import { apiClient } from "@/lib/apiClient";
import { firstWebsiteRedirect, isFocusedOnboarding } from "@/app/layouts/CustomerPortalLayout";
import { SIDE_CARD_WIDTH, SPOT_PADDING, placeBubble, sideRoom } from "./GuidedTour";
import { CustomerOnboardingProgressInputSchema } from "@habesha/contracts";
import {
  RECOMMENDED_DESIGN,
  WIZARD_GUIDE_PAGE,
  completeWizardGuideStep,
  initialWizardGuide,
  nextWizardGuideStep,
  previousWizardGuideStep,
  stepForPage,
  wizardGuideSteps,
} from "./wizardGuide";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const all = wizardGuideSteps({ typeChoosable: true, needsConfirmation: true });
const g = guidance.wizardGuide;
type Box = { top: number; left: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > 0 && Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > 0;
const phone = { top: 0, left: 0, width: 390, height: 844 };
const desktop = { top: 0, left: 0, width: 1440, height: 900 };

test("the guide starts on the welcome page, then the website type, and covers every field in the order the customer meets them", () => {
  assert.deepEqual(all, ["welcome", "website-type", "business-name", "description", "contact", "address", "design", "confirm", "create"]);
  assert.deepEqual(all.map((step) => WIZARD_GUIDE_PAGE[step]), [1, 2, 2, 2, 2, 3, 4, 4, 4], "steps follow the wizard's pages, never jumping back");
  assert.deepEqual(wizardGuideSteps({ typeChoosable: false, needsConfirmation: false }), ["welcome", "business-name", "description", "contact", "address", "design", "create"], "no type or confirmation step once the account's type is set");
});

test("it starts by itself only for a customer creating their first website who has not hidden or finished it", () => {
  const options = { eligible: true, page: 1, steps: all };
  assert.deepEqual(initialWizardGuide({ outcome: null, step: null }, options), { open: true, step: "welcome" }, "the first bubble points at Begin setup");
  assert.deepEqual(initialWizardGuide({ outcome: null, step: null }, { ...options, eligible: false }), { open: false, step: undefined }, "adding another website, or a failed load, gets no guide");
  assert.deepEqual(initialWizardGuide(undefined, options), { open: false, step: undefined }, "nothing opens before the server answers");
  for (const outcome of ["hidden", "completed", "skipped"] as const) assert.equal(initialWizardGuide({ outcome, step: "description" }, options).open, false, outcome);
});

test("it resumes after a reload at the saved step, or at the right step for the page the wizard reopens on", () => {
  const options = { eligible: true, steps: all };
  assert.deepEqual(initialWizardGuide({ outcome: null, step: "description" }, { ...options, page: 2 }), { open: true, step: "description" });
  assert.deepEqual(initialWizardGuide({ outcome: null, step: "description" }, { ...options, page: 3 }), { open: true, step: "address" });
  assert.deepEqual(initialWizardGuide({ outcome: null, step: "not-a-step" }, { ...options, page: 4 }), { open: true, step: "design" });
  assert.equal(stepForPage(all, "address", 2, "back"), "contact", "going back lands on the previous page's last step");
  assert.equal(stepForPage(all, "business-name", 1, "back"), "welcome");
});

test("doing the highlighted thing moves the guide on, within the page only", () => {
  const open = { open: true, step: "website-type" as const };
  assert.deepEqual(completeWizardGuideStep(open, all, "website-type"), { open: true, step: "business-name" }, "picking a type moves on to the name");
  assert.equal(completeWizardGuideStep({ open: true, step: "description" }, all, "website-type").step, "description", "changing the type later doesn't pull the guide back");
  assert.equal(completeWizardGuideStep({ open: true, step: "address" }, all, "design").step, "address", "a field on another page changes nothing");
  assert.deepEqual(completeWizardGuideStep({ open: true, step: "design" }, all, "design"), { open: true, step: "confirm" }, "choosing a design advances");
  assert.deepEqual(nextWizardGuideStep(all, "contact"), { step: "address", changesPage: true });
  assert.deepEqual(previousWizardGuideStep(all, "business-name"), { step: "website-type", changesPage: false });
  assert.deepEqual(previousWizardGuideStep(all, "website-type"), { step: "welcome", changesPage: true });
  assert.deepEqual(nextWizardGuideStep(all, "create"), { step: undefined, changesPage: false });
});

test("the wizard uses the editor tour's component, in its interactive mode, with one small counter and no second bar", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /<GuidedTour closeLabel=\{guideCopy\.hide\} countLabel=\{guideCopy\.count\}[\s\S]*?interactive[\s\S]*?showBar=\{false\} steps=\{tourSteps\}/u);
  assert.equal(g.count(2, 8), "2 of 8");
  assert.doesNotMatch(wizard, /copy\.stepOf\(/u, "the conflicting 'Step 1 of 3' labels are gone; the top progress bar stays");
  assert.match(wizard, /aria-label=\{copy\.progressLabel\}/u);
  for (const step of all) assert.match(wizard, new RegExp(`data-guide=(\\{step === 1 \\? )?"${step}"`, "u"), `${step} has an anchor for the bubble`);
});

test("required steps can't be skipped: Next stays disabled until the field is done, and says what is missing", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /"website-type": Boolean\(data\.businessType\), "business-name": nameReady, description: Boolean\(data\.description\?\.trim\(\)\), contact: contactReady, address: slugState === "available", design: designChosen, confirm: typeConfirmed/u);
  assert.match(wizard, /canAdvance: ready\[id\],\s*blockedMessage: copyFor\.blocked/u);
  for (const step of ["website-type", "business-name", "description", "address", "design", "confirm"] as const) assert.ok((g.steps[step] as { blocked?: string }).blocked, `${step} explains what is missing`);
  const tour = await source("./GuidedTour.tsx");
  assert.match(tour, /if \(step\.canAdvance === false\) \{ setBlocked\(true\); setNudge\(\(value\) => value \+ 1\); return; \}/u, "a blocked Next shakes and explains instead of moving on");
  assert.match(tour, /aria-disabled=\{step\.canAdvance === false \|\| undefined\}/u);
});

test("the welcome and create bubbles have no Next: the highlighted button is the only way forward", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /hideNext: id === "welcome" \|\| id === "create"/u);
  assert.match(g.steps.welcome.body, /^Click here to start\./u);
});

test("name and description suggestions exist for every website type, as short chips that keep the bubble compact", async () => {
  for (const type of ["cafe-bakery", "restaurant", "personal", "e-commerce"] as const) {
    assert.equal(g.steps["business-name"].suggestions[type].length, 3, type);
    const examples = g.steps.description.examples[type];
    assert.ok(examples.length >= 2 && examples.length <= 3, type);
    for (const example of examples) {
      assert.ok(example.label.length <= 18, `"${example.label}" fits on a chip`);
      assert.ok(example.text.length >= 80 && example.text.length <= 250, `"${example.text}" is a good-length description`);
    }
  }
  const wizardSource = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizardSource, /steps\["business-name"\]\.suggestions\[typeKey\]/u, "name suggestions follow the chosen type");
  assert.match(wizardSource, /steps\.description\.examples\[typeKey\]/u, "description ideas follow the chosen type");
  assert.match(wizardSource, /className="gt-chips gt-chips--row"/u, "on a phone the ideas are one swipeable row");
  assert.equal(g.steps["business-name"].suggestions["cafe-bakery"][0], "Buna House Café");
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /onClick=\{\(\) => pickBusinessName\(name\)\}/u);
  assert.match(wizard, /onClick=\{\(\) => insertDescriptionExample\(example\.text\)\}/u);
  assert.match(wizard, /update\(\{ description: example \}\); focusField\(descriptionRef\.current, example\)/u, "an example goes into the field, ready to edit");
  assert.match(wizard, /id === "contact" && contactEmpty \? \{ skip: \{ label: guideCopy\.skip/u);
  assert.match(wizard, /onKeyDown=\{enterAdvances\("business-name", nameReady\)\}/u, "Enter after typing a name moves on");
});

test("one set of controls: the form's Back and Continue hide while the guide is open, except a button it points at", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /const guideControls = guide\.open && guide\.step !== undefined;/u);
  assert.match(wizard, /\$\{guideControls \? "invisible" : ""\}/u, "Back hides");
  assert.match(wizard, /\$\{guideControls && step > 1 \? "invisible" : ""\}[^>]*data-guide=\{step === 1 \? "welcome" : undefined\}/u, "Continue hides, but Begin setup stays as the target");
});

test("a new customer starts with no design selected, so no hidden design is ever preselected", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /const \[templateId, setTemplateId\] = useState<CafeTemplateDesignId>\(\);/u);
  assert.doesNotMatch(wizard, /"modern-editorial"/u);
  assert.match(wizard, /if \(!generatedTemplateId && !catalogTemplateId && !templateId\) \{\s*notify\.error\(copy\.designs\.required/u);
  const picker = await source("../websites/TemplatePicker.tsx");
  assert.match(picker, /\(catalogValue \?\? value\) !== undefined && visibilityById\.get/u, "no 'now hidden' warning without a selection");
  assert.equal(RECOMMENDED_DESIGN["cafe-bakery"], "cafe-urban");
  assert.equal(g.recommended["cafe-bakery"], "Popular for cafés");
});

test("the bubble sits beside the cut-out, never over it and never off-screen", () => {
  const field = { top: 300, left: 40, width: 600, height: 120 };
  const below = placeBubble(field, { width: 380, height: 240 }, desktop);
  assert.equal(below.arrow?.side, "top", "below the element, the arrow points up at it");
  assert.ok(!overlaps({ ...below, width: 380, height: 240 }, field));
  const nearBottom = { top: 700, left: 40, width: 300, height: 120 };
  const above = placeBubble(nearBottom, { width: 380, height: 240 }, desktop);
  assert.equal(above.arrow?.side, "bottom", "no room below: above, pointing down");
  assert.ok(above.top >= 12 && !overlaps({ ...above, width: 380, height: 240 }, nearBottom));
  const right = placeBubble({ top: 100, left: 1400, width: 30, height: 30 }, { width: 380, height: 200 }, desktop);
  assert.ok(right.left + 380 <= 1440 - 12, "kept inside the right edge");
  assert.ok(right.arrow && "x" in right.arrow && right.arrow.x > 300, "the arrow still points at the element");
});

test("the wizard's bubble sits beside the field on wide screens, else above it, so the next field stays uncovered", () => {
  const field = { top: 300, left: 360, width: 700, height: 110 };
  const beside = placeBubble(field, { width: SIDE_CARD_WIDTH, height: 220 }, desktop, undefined, { side: true, aboveFirst: true });
  assert.equal(beside.arrow?.side, "left", "beside the field, the arrow points left at it");
  assert.equal(beside.left, 360 + 700 + 14);
  assert.ok(!overlaps({ ...beside, width: SIDE_CARD_WIDTH, height: 220 }, field) && beside.left + SIDE_CARD_WIDTH <= 1440 - 12);
  assert.ok(sideRoom(field, desktop) >= SIDE_CARD_WIDTH);
  const narrowField = { top: 420, left: 20, width: 350, height: 90 };
  const above = placeBubble(narrowField, { width: 366, height: 200 }, phone, undefined, { aboveFirst: true });
  assert.equal(above.arrow?.side, "bottom", "on a phone the bubble goes above the field it describes");
  assert.ok(above.top + 200 <= narrowField.top && above.top >= 12);
  const nearTop = { top: 60, left: 20, width: 350, height: 90 };
  assert.equal(placeBubble(nearTop, { width: 366, height: 200 }, phone, undefined, { aboveFirst: true }).arrow?.side, "top", "below only when there is no room above");
});

test("the website type comes first; asking for suggestions without one shows a toast and points at the type cards", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.ok(wizard.indexOf('data-guide="website-type"') < wizard.indexOf('data-guide="business-name"'), "type before business name");
  assert.match(wizard, /const emptyData: Partial<CustomerOnboardingData> = \{\};/u, "nothing is preselected for a new customer");
  assert.match(wizard, /notify\.warning\(guideCopy\.needType, \{ id: "need-type" \}\);\s*setTypeFlash\(true\);/u);
  assert.match(wizard, /onHelpOpen=\{typeMissing \? needType : undefined\}>/u, "the ? on business name and description asks for a type first");
  assert.match(wizard, /if \(guide\.step === "business-name" \|\| guide\.step === "description"\) \{ guide\.goTo\("website-type"\); needType\(\); \}/u, "the guide goes back to the type");
  assert.equal(g.needType, "Choose your website type first so we can suggest names and descriptions.");
});

test("form mistakes: the field turns red with a short message, a red toast says how many, and focus moves to the first", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /if \(step === 2 && !fullData\.success && showFieldErrors\(businessErrors\(\)\)\) return;/u);
  assert.match(wizard, /return reportFormErrors\(\[/u);
  assert.match(wizard, /aria-\[invalid=true\]:border-danger/u);
  const field = await source("../customer/GuidedField.tsx");
  assert.match(field, /\{error && <p className="font-medium leading-5 text-danger" id=\{errorId\}>\{error\}<\/p>\}/u);
  assert.match(field, /"aria-invalid": true as const/u);
});

test("autosave accepts half-typed answers; only real connection or server problems show a red toast", async () => {
  const progress = (data: Record<string, unknown>) => CustomerOnboardingProgressInputSchema.safeParse({ step: 2, data }).success;
  assert.ok(progress({ businessName: "Buna", description: "", email: "hello@", phone: "+251 9" }), "a field being typed is saved as it is");
  assert.ok(!progress({ businessName: "x".repeat(201) }), "lengths are still limited");
  assert.ok(!progress({ description: "a\u0000b" }), "and the database never gets a null character");
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /if \(failureKind\(cause\) === "validation"\) return;\s*notify\.failure\(cause, copy\.errors\.saveFailed, \{ id: "wizard-save", retry:/u);
  assert.doesNotMatch(wizard, /Check your connection and try again/u, "the old catch-all message is gone");
});

test("on a phone, a tall area docks the bubble on an edge, away from the field being typed into", () => {
  const group = { top: 60, left: 30, width: 330, height: 520 };
  const card = { width: 366, height: 260 };
  const docked = placeBubble(group, card, phone);
  assert.equal(docked.top, 844 - 260 - 12, "docked along the bottom edge");
  const lowField = { top: 520, left: 38, width: 314, height: 48 };
  const flipped = placeBubble(group, card, phone, lowField);
  assert.equal(flipped.top, 12, "flips to the top when the focused field is underneath");
  assert.ok(!overlaps({ ...flipped, width: 366, height: Math.min(260, flipped.maxHeight!) }, lowField));
  const keyboard = { top: 0, left: 0, width: 390, height: 464 };
  const textarea = { top: 60, left: 38, width: 314, height: 80 };
  const squeezed = placeBubble({ top: 20, left: 30, width: 330, height: 300 }, { width: 366, height: 420 }, keyboard, textarea);
  assert.ok(!overlaps({ ...squeezed, width: 366, height: Math.min(420, squeezed.maxHeight!) }, textarea), "with the keyboard open the bubble scrolls inside rather than covering the field");
  assert.ok(squeezed.top + Math.min(420, squeezed.maxHeight!) <= 464, "and stays on screen");
});

test("the spotlight is a cut-out with padding drawn on an overlay, so it never moves or overlaps the page's own content", async () => {
  assert.equal(SPOT_PADDING, 8);
  const tour = await source("./GuidedTour.tsx");
  assert.match(tour, /shade\(\{ top: 0, left: 0, width: vw, height: Math\.max\(0, spot\.top\) \}, "top"\)/u, "four shade panels around the hole");
  const css = await source("../../styles/global.css");
  assert.match(css, /\.gt-tour-spot \{[^}]*border-radius: 14px; box-shadow: 0 0 0 200vmax [^,]+, inset 0 0 0 2px var\(--brass\)/u, "the dimming is the cut-out's own shadow, so its corners are rounded, and the outline is drawn inside it");
  assert.match(css, /\.gt-tour-shade \{ background: transparent; \}/u, "the four panels only catch clicks");
  const studio = await source("../../styles/templateStudio.css");
  assert.match(studio, /\.ts-tour-spot \{[^}]*border-radius: 12px; box-shadow: 0 0 0 200vmax/u, "the editor tour's cut-out is rounded the same way");
  assert.doesNotMatch(css, /wizard-guide-spot/u, "the old in-form highlight is gone");
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.gt-tour-spot, \.gt-tour-shade \{ transition: none; \}/u);
});

test("the page can't be scrolled away from a step, except inside the bubble or within a highlighted area taller than the screen", async () => {
  const tour = await source("./GuidedTour.tsx");
  assert.match(tour, /document\.addEventListener\("wheel", onWheel, \{ passive: false \}\)/u);
  assert.match(tour, /document\.addEventListener\("touchmove", onTouch, \{ passive: false \}\)/u);
  assert.match(tour, /if \(cardRef\.current\?\.contains\(node\)\) return true;\s*return Boolean\(targetRef\.current\?\.contains\(node\) && tall\(\)\);/u);
  assert.match(tour, /\[" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"\]/u, "keyboard scrolling is blocked too, but not typing in a field");
  assert.match(tour, /if \(event\.touches\.length > 1\) return;/u, "pinch zoom keeps working");
  assert.match(tour, /Scrolling a tall area stops at its edges/u);
});

test("hiding, showing and moving through the guide is saved on the server as the wizard_guide step", async () => {
  const calls: unknown[][] = [];
  const original = apiClient.put;
  apiClient.put = (async (...args: unknown[]) => { calls.push(args); return { data: { success: true, data: { guideKey: "wizard_guide", outcome: null, step: "description", updatedAt: "2026-12-20T09:00:00.000Z" } } }; }) as typeof apiClient.put;
  try {
    assert.equal((await saveCustomerGuideProgress("wizard_guide", null, "description")).step, "description");
    await saveCustomerGuideProgress("wizard_guide", "hidden", "contact");
  } finally { apiClient.put = original; }
  assert.deepEqual(calls[0]!.slice(0, 2), ["/customer/guides/wizard_guide", { outcome: null, step: "description" }]);
  assert.deepEqual(calls[1]!.slice(0, 2), ["/customer/guides/wizard_guide", { outcome: "hidden", step: "contact" }]);
});

test("until the first website exists, portal pages send a self-registered customer back to setup", () => {
  const setup = { needsFirstWebsite: true, selfService: true };
  for (const page of ["/customer/dashboard", "/customer/websites", "/customer/subscription", "/customer/account", "/customer/team"]) assert.equal(firstWebsiteRedirect(page, "", setup), "/customer/onboarding", page);
  assert.equal(firstWebsiteRedirect("/customer/onboarding", "", setup), undefined, "the wizard itself stays");
  assert.equal(firstWebsiteRedirect("/customer/support", "", setup), undefined, "support stays reachable");
  assert.equal(firstWebsiteRedirect("/customer/dashboard", "", { ...setup, selfService: undefined }), undefined, "nothing happens before the setup state is known");
});

test("administrator-made accounts and customers with a website are not redirected or put in the focused setup", () => {
  assert.equal(firstWebsiteRedirect("/customer/dashboard", "", { needsFirstWebsite: true, selfService: false }), undefined);
  assert.equal(firstWebsiteRedirect("/customer/dashboard", "", { needsFirstWebsite: false, selfService: true }), undefined);
  assert.equal(isFocusedOnboarding("/customer/onboarding", "", true), true);
  assert.equal(isFocusedOnboarding("/customer/onboarding", "", false), false);
  assert.equal(isFocusedOnboarding("/customer/onboarding", "?create=1", true), false, "adding another website keeps the portal menu");
});
