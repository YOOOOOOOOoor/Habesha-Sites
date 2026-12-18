import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { CustomerPortalContext, type CustomerPortalState } from "@/app/providers/CustomerPortalContext";
import { WebsiteTeamPage } from "./WebsiteTeamPage.js";

test("website team route hides management actions when owner access is unavailable", () => {
  const state = { needsFirstWebsite: false, notifications: [], unreadSupport: false, loading: false, retry() {}, refreshNotifications: async () => {} } as CustomerPortalState;
  const html = renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(CustomerPortalContext.Provider, { value: state }, createElement(WebsiteTeamPage))));
  assert.match(html, /Team management is owner-only/u);
  assert.doesNotMatch(html, /Invite a team member|Active members|Pending invitations|Send invite/u);
});
