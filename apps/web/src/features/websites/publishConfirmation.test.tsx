import assert from "node:assert/strict";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { runSingleFlight } from "./singleFlight";

const editor = readFileSync(new URL("../../routes/WebsiteContentEditorPage.tsx", import.meta.url), "utf8");
const dialog = readFileSync(new URL("../../components/ConfirmationDialog.tsx", import.meta.url), "utf8");

test("publish confirmation has accessible dialog semantics and the requested actions", () => {
  const html = renderToStaticMarkup(createElement(ConfirmationDialog, {
    title: "Publish this website?",
    description: "You are about to publish the saved draft. Visitors will be able to see the updated website.",
    confirmLabel: "Publish website",
    onCancel: () => undefined,
    onConfirm: () => undefined,
  }));
  assert.match(html, /role="alertdialog"/u);
  assert.match(html, /aria-modal="true"/u);
  assert.match(html, /aria-labelledby="[^"]+" aria-describedby="[^"]+"/u);
  assert.match(html, /Publish this website\?/u);
  assert.match(html, /You are about to publish the saved draft\. Visitors will be able to see the updated website\./u);
  assert.match(html, />Cancel</u);
  assert.match(html, />Publish website</u);
});

test("publish button only opens the dialog, confirmation invokes publishing, and feedback uses toasts", () => {
  assert.match(editor, /const openPublishDialog = \(\) => \{[\s\S]*?setPublishDialogOpen\(true\);\s*\};/u);
  assert.match(editor, /onClick=\{openPublishDialog\}/u);
  assert.match(editor, /onCancel=\{\(\) => \{ if \(!publishing\) setPublishDialogOpen\(false\); \}\}/u);
  assert.match(editor, /onConfirm=\{\(\) => void publish\(\)\}/u);
  assert.match(editor, /setPublishDialogOpen\(false\);\s*setNotice\(message\);\s*notify\.success\(message\)/u);
  assert.match(editor, /setPublishError\(message\);[\s\S]{0,160}notify\.failure\(cause, "Website could not be published\. Please try again\.", \{ retry: \(\) => void publish\(\) \}\)/u);
  assert.doesNotMatch(editor.slice(editor.indexOf("const publish = async"), editor.indexOf("if (loading || record?.id")), /window\.(confirm|alert)/u);
  assert.match(dialog, /event\.key === "Escape"/u);
  assert.match(dialog, /cancelRef\.current\?\.focus\(\)/u);
  assert.match(dialog, /previouslyFocused\.focus\(\)/u);
  assert.match(dialog, /event\.shiftKey && document\.activeElement === first/u);
});

test("busy dialog exposes loading state, disables both choices, and renders errors", () => {
  const html = renderToStaticMarkup(createElement(ConfirmationDialog, {
    title: "Publish this website?", description: "Publish the saved changes.", confirmLabel: "Publish website",
    busy: true, error: "The server could not complete the request.", onCancel: () => undefined, onConfirm: () => undefined,
  }));
  assert.match(html, /aria-busy="true"/u);
  assert.equal((html.match(/disabled=""/gu) ?? []).length, 2);
  assert.match(html, /Publishing…/u);
  assert.match(html, /role="alert"/u);
  assert.match(html, /The server could not complete the request\./u);
});

test("single-flight guard skips overlapping publish confirmations and releases after failures", async () => {
  const lock = { current: false };
  let resolveFirst!: () => void;
  let requests = 0;
  const first = runSingleFlight(lock, async () => {
    requests += 1;
    await new Promise<void>((resolve) => { resolveFirst = resolve; });
    return "published";
  });
  const duplicate = await runSingleFlight(lock, async () => { requests += 1; return "duplicate"; });
  assert.deepEqual(duplicate, { executed: false });
  assert.equal(requests, 1);
  resolveFirst();
  assert.deepEqual(await first, { executed: true, value: "published" });

  await assert.rejects(runSingleFlight(lock, async () => { throw new Error("publish failed"); }), /publish failed/u);
  assert.equal(lock.current, false);
});
