import assert from "node:assert/strict";
import { test } from "node:test";
import { PUBLIC_SITE_STYLE_FALLBACK_MS, revealWhenPublicStylesReady, type StylesheetLoadTarget } from "./publicSiteStyleReadiness.js";

class FakeStylesheet implements StylesheetLoadTarget {
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(type: "load" | "error", listener: () => void) { const listeners = this.listeners.get(type) ?? new Set(); listeners.add(listener); this.listeners.set(type, listeners); }
  removeEventListener(type: "load" | "error", listener: () => void) { this.listeners.get(type)?.delete(listener); }
  dispatch(type: "load" | "error") { for (const listener of this.listeners.get(type) ?? []) listener(); }
  listenerCount() { return [...this.listeners.values()].reduce((count, listeners) => count + listeners.size, 0); }
}

function fixture(initiallyReady = false) {
  const stylesheet = new FakeStylesheet();
  let ready = initiallyReady;
  let now = 0;
  let revealedAt: number | undefined;
  let timer: { callback: () => void; deadline: number } | undefined;
  const cancel = (handle: unknown) => { if (timer === handle) timer = undefined; };
  const schedule = (callback: () => void, delayMs: number) => { timer = { callback, deadline: now + delayMs }; return timer; };
  const cleanup = revealWhenPublicStylesReady({ stylesheets: [stylesheet], isReady: () => ready, reveal: () => { revealedAt ??= now; }, schedule, cancel });
  return {
    stylesheet,
    setReady(value: boolean) { ready = value; },
    advance(milliseconds: number) { now += milliseconds; if (timer && timer.deadline <= now) { const due = timer; timer = undefined; due.callback(); } },
    get revealedAt() { return revealedAt; },
    get hasTimer() { return timer !== undefined; },
    cleanup,
  };
}

test("already-loaded public CSS reveals immediately without starting a fallback timer", () => {
  const state = fixture(true);
  assert.equal(state.revealedAt, 0);
  assert.equal(state.hasTimer, false);
});

test("public CSS load at 500ms reveals immediately instead of waiting for the fallback", () => {
  const state = fixture();
  state.advance(500);
  state.setReady(true);
  state.stylesheet.dispatch("load");
  assert.equal(state.revealedAt, 500);
  assert.equal(state.hasTimer, false);
  assert.equal(state.stylesheet.listenerCount(), 0);
});

test("public CSS load at 1.5 seconds reveals at its load event", () => {
  const state = fixture();
  state.advance(1_500);
  state.setReady(true);
  state.stylesheet.dispatch("load");
  assert.equal(state.revealedAt, 1_500);
});

test("stylesheet timeout reveals at the strict two-second maximum", () => {
  const state = fixture();
  state.advance(PUBLIC_SITE_STYLE_FALLBACK_MS - 1);
  assert.equal(state.revealedAt, undefined);
  state.advance(1);
  assert.equal(state.revealedAt, PUBLIC_SITE_STYLE_FALLBACK_MS);
  assert.equal(state.stylesheet.listenerCount(), 0);
});

test("stylesheet errors reveal the site immediately and remove listeners", () => {
  const state = fixture();
  state.advance(75);
  state.stylesheet.dispatch("error");
  assert.equal(state.revealedAt, 75);
  assert.equal(state.hasTimer, false);
  assert.equal(state.stylesheet.listenerCount(), 0);
});

test("cleanup cancels pending listeners and prevents a later reveal", () => {
  const state = fixture();
  state.cleanup();
  state.setReady(true);
  state.stylesheet.dispatch("load");
  state.advance(PUBLIC_SITE_STYLE_FALLBACK_MS);
  assert.equal(state.revealedAt, undefined);
  assert.equal(state.stylesheet.listenerCount(), 0);
});
