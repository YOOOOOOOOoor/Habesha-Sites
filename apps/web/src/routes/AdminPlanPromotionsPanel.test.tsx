import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminPlanPromotionsPanel } from "./AdminPlanPromotionsPanel.js";

test("admin promotion form exposes scheduling, plan, period, percentage and reason inputs",()=>{
  const html=renderToStaticMarkup(createElement(AdminPlanPromotionsPanel));
  for(const phrase of ["Limited-time promotions","Promotion name","Plan","Billing period","Discount percentage","Start date and time","End date and time","Reason","Schedule promotion"])assert.ok(html.includes(phrase),phrase);
});
