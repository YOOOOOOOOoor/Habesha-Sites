import assert from "node:assert/strict";
import test from "node:test";
import { getAdminDestination, isWebsiteEditorRoute } from "./adminNavigation.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Route, Routes, StaticRouter } from "react-router";
import { AdminSidebarNavigation, AdminTabBar } from "./AdminLayout.js";
import { CustomerPortalNavigation } from "./CustomerPortalLayout.js";
import { AdminDashboardActivityFeed, AdminDashboardQueueCard, AdminPage } from "@/routes/AdminPage";
import { AdminSupportPage } from "@/routes/AdminSupportPage";
import { readFile } from "node:fs/promises";

test("admin navigation identifies each primary destination and website detail routes", () => {
  assert.equal(getAdminDestination("/admin"), "overview");
  assert.equal(getAdminDestination("/admin/analytics"), "analytics");
  assert.equal(getAdminDestination("/admin/websites"), "websites");
  assert.equal(getAdminDestination("/admin/websites/new"), "create");
  assert.equal(getAdminDestination("/admin/plans"), "subscriptions");
  assert.equal(getAdminDestination("/admin/subscriptions"), "subscriptions");
  assert.equal(getAdminDestination("/admin/websites/site-id/settings"), "websites");
  assert.equal(getAdminDestination("/admin/websites/site-id/editor"), "websites");
});

test("website editor route detection is limited to website editor pages", () => {
  assert.equal(isWebsiteEditorRoute("/admin/websites/site-id/editor"), true);
  assert.equal(isWebsiteEditorRoute("/admin/websites/site-id/editor/"), true);
  assert.equal(isWebsiteEditorRoute("/admin/websites/site-id/settings"), false);
  assert.equal(isWebsiteEditorRoute("/admin/websites/new"), false);
  assert.equal(isWebsiteEditorRoute("/admin"), false);
});

test("admin navigation groups all requested routes and highlights the active destination", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/payments" }, createElement(AdminSidebarNavigation, { pathname: "/admin/payments" })));
  for (const heading of ["Main", "Website Management", "Customers &amp; Support", "Billing &amp; Plans", "System"]) assert.match(html, new RegExp(heading, "u"));
  for (const path of ["/admin", "/admin/analytics", "/admin/templates", "/admin/websites", "/admin/websites/new", "/admin/customers", "/admin/subscriptions", "/admin/payments", "/admin/payment-accounts", "/admin/support", "/admin/publishing-approval", "/admin/activity", "/admin/homepage"]) assert.match(html, new RegExp(`href="${path.replaceAll("/", "\\/")}"`, "u"));
  const labels = ["Overview", "Analytics", "Websites", "Create Website", "Templates &amp; Defaults", "Publishing Approval", "Home Page", "Customers", "Support Inbox", "Subscriptions", "Payments", "Payment Accounts", "Activity Logs"];
  let lastIndex = -1;
  for (const label of labels) {
    const index = html.indexOf(label);
    assert.ok(index > lastIndex, `${label} should appear in the intended group ordering`);
    lastIndex = index;
  }
  assert.doesNotMatch(html, /Plan &amp; Features/u);
  const activeLink = html.match(/<a[^>]*href="\/admin\/payments"[^>]*>/u)?.[0] ?? "";
  assert.match(activeLink, /aria-current="page"/u);
  assert.match(activeLink, /portal-nav-item--active/u);
});

test("admin and customer links share the same active navigation treatment while keeping separate destinations", () => {
  const admin = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin" }, createElement(AdminSidebarNavigation, { pathname: "/admin" })));
  const customer = renderToStaticMarkup(createElement(StaticRouter, { location: "/customer/dashboard" }, createElement(CustomerPortalNavigation, { pathname: "/customer/dashboard", onSignOut: () => undefined })));
  const sharedActiveStyle = "class=\"portal-nav-item portal-nav-item--active\"";
  assert.ok(admin.includes(sharedActiveStyle));
  assert.ok(customer.includes(sharedActiveStyle));
  assert.match(admin, /href="\/admin\/payments"/u);
  assert.doesNotMatch(admin, /href="\/customer\/subscription"/u);
  assert.match(customer, /href="\/customer\/subscription"/u);
  assert.doesNotMatch(customer, /href="\/admin\/payments"/u);
});

test("template defaults route remains highlighted under the Template Library destination", () => {
  assert.equal(getAdminDestination("/admin/templates"), "templates");
  assert.equal(getAdminDestination("/admin/template-defaults/ethiopian-heritage"), "templates");
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/template-defaults/ethiopian-heritage" }, createElement(AdminSidebarNavigation, { pathname: "/admin/template-defaults/ethiopian-heritage" })));
  assert.match(html, /aria-current="page"[^>]*href="\/admin\/templates"/u);
});

test("customer details and existing workflow entry points resolve to the prominent Customers destination", () => {
  assert.equal(getAdminDestination("/admin/customers/123"), "customers");
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/customers/123" }, createElement(AdminSidebarNavigation, { pathname: "/admin/customers/123" })));
  assert.match(html, /aria-current="page"[^>]*href="\/admin\/customers"/u);
});

test("collapsed admin navigation keeps accessible icon tooltips and hides visible labels", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin" }, createElement(AdminSidebarNavigation, { pathname: "/admin", collapsed: true })));
  assert.match(html, /data-tip="Overview"/u);
  assert.match(html, /aria-label="Support Inbox"/u);
  assert.match(html, /<span aria-hidden="true" class="sr-only">Support Inbox<\/span>/u);
  assert.doesNotMatch(html, /class="px-3 text-\[10px\] font-semibold uppercase tracking/u);
});

test("main admin sidebar has a single Home Page destination", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/homepage/content/faq" }, createElement(AdminSidebarNavigation, { pathname: "/admin/homepage/content/faq" })));
  assert.match(html, /aria-label="Home Page"/u);
  assert.equal((html.match(/href="\/admin\/homepage"/gu) ?? []).length, 1);
  assert.doesNotMatch(html, /Homepage Editor|Platform Configuration/u);
  assert.match(html, /aria-current="page"[^>]*href="\/admin\/homepage"/u);
});

test("Home Page opens the full-window editor behind the admin session, and old links still arrive",async()=>{
  const routes = await readFile(new URL("../router/AppRouter.tsx", import.meta.url), "utf8");
  const guard = routes.indexOf("<Route element={<AdminRoute />}>");
  const editor = routes.indexOf('<Route path="admin/homepage" element={<AdminHomepageEditorPage />} />');
  const preview = routes.indexOf('<Route path="admin/homepage/preview" element={<AdminHomepagePreviewPage />} />');
  const layout = routes.indexOf('<Route path="admin" element={<AdminLayout />}>');
  assert.ok(guard >= 0 && editor > guard && editor < layout, "the editor is admin-only and outside the admin layout");
  assert.ok(preview >= 0 && preview < guard, "the preview frame stays mounted while the session is re-checked: it renders only what the editor posts");
  assert.match(routes,/path="homepage\/content\/:section" element=\{<LegacyHomepageSectionRedirect \/>\}/u);
  assert.match(routes,/path="homepage\/platform-configuration" element=\{<Navigate replace to="\/admin\/subscriptions\?tab=plans" \/>\}/u);
  const { legacyHomepageSectionTarget } = await import("@/routes/AdminHomepageEditorPage");
  assert.equal(legacyHomepageSectionTarget("examples"), "/admin/homepage?section=templates");
  assert.equal(legacyHomepageSectionTarget("faq"), "/admin/homepage?section=faq");
  assert.equal(legacyHomepageSectionTarget("sections"), "/admin/homepage");
});

test("admin overview presents live-data areas and honest loading states", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin" }, createElement(AdminPage)));
  for (const label of ["Total websites", "Active subscriptions", "Total customers", "Suspended websites", "Payments awaiting review", "Publishing approvals", "Support conversations needing attention", "Needs attention", "Recent activity", "Open support inbox"]) assert.match(html, new RegExp(label, "u"));
  assert.doesNotMatch(html, /Not available/u);
  assert.match(html, /Loading/u);
});

test("dashboard queue cards render loading, empty, unavailable, and linked states",()=>{
  const loading=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardQueueCard,{title:"Payments awaiting review",loading:true,description:"Review submissions.",emptyText:"No payments need review.",to:"/admin/payments",icon:null})));
  assert.match(loading,/Payments awaiting review: loading/u);assert.match(loading,/>Loading</u);
  const empty=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardQueueCard,{title:"Payments awaiting review",count:0,loading:false,description:"Review submissions.",emptyText:"No payments need review.",to:"/admin/payments",icon:null})));
  assert.match(empty,/No payments need review/u);assert.match(empty,/href="\/admin\/payments"/u);
  const unavailable=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardQueueCard,{title:"Payments awaiting review",loading:false,unavailable:true,description:"Review submissions.",emptyText:"No payments need review.",to:"/admin/payments",icon:null})));
  assert.match(unavailable,/count unavailable/u);assert.match(unavailable,/>Unavailable</u);assert.doesNotMatch(unavailable,/No payments need review/u);
});

test("recent activity renders loading, error, empty, and linked events without private details",()=>{
  const loading=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardActivityFeed,{loading:true,onRetry:()=>undefined})));
  assert.match(loading,/role="status"/u);assert.match(loading,/Loading recent activity/u);
  const error=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardActivityFeed,{loading:false,error:"Activity unavailable",onRetry:()=>undefined})));
  assert.match(error,/role="alert"/u);assert.match(error,/Retry/u);
  const empty=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardActivityFeed,{loading:false,events:[],onRetry:()=>undefined})));
  assert.match(empty,/No recent activity has been recorded/u);
  const feed=renderToStaticMarkup(createElement(StaticRouter,{location:"/admin"},createElement(AdminDashboardActivityFeed,{loading:false,events:[{id:"event-id",actor:"Admin",action:"customer.registered",resource:"customer",resourceId:"private-customer-id",occurredAt:"2026-11-27T00:00:00.000Z"}],onRetry:()=>undefined})));
  assert.match(feed,/href="\/admin\/customers\/private-customer-id"/u);assert.match(feed,/Customer registered/u);assert.doesNotMatch(feed,/>[^<]*private-customer-id[^<]*</u);assert.doesNotMatch(feed,/sensitive detail/u);
});

test("admin sidebar is explicitly visible at desktop breakpoints while closed on mobile", async () => {
  const source = await readFile(new URL("./AdminLayout.tsx", import.meta.url), "utf8");
  assert.match(source, /lg:visible lg:translate-x-0[\s\S]*?mobileOpen \? "visible translate-x-0" : "invisible -translate-x-full"/u);
  assert.match(source, /aria-label=\{sidebarCollapsed \? "Expand admin navigation" : "Collapse admin navigation"\}/u);
  assert.match(source, /useState\(false\)/u);
});

test("admin support inbox renders live status summaries and a responsive list/detail workspace", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/support" }, createElement(AdminSupportPage)));
  assert.match(html, /Support Inbox/u);
  assert.match(html, /Customer care operations/u);
  assert.match(html, /Open/u);
  assert.match(html, /In progress/u);
  assert.match(html, /Waiting for customer/u);
  assert.match(html, /Resolved/u);
  assert.doesNotMatch(html, /Status totals are unavailable|Not reported/u);
  assert.match(html, /Support status summaries/u);
  assert.match(html, /aria-label="Support conversations"/u);
  assert.match(html, /aria-label="Conversation details"/u);
  assert.match(html, /Priority requests are first; unresolved requests are oldest first/u);
  assert.match(html, /Loading conversations/u);
});

test("pending work badges are accessible and remain visible in a collapsed admin sidebar", () => {
  const regular = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/support" }, createElement(AdminSidebarNavigation, { pathname: "/admin/support", counts: { paymentReviews: 4, publicationApprovals: 3, supportUnread: 2 } })));
  assert.match(regular, /Support Inbox, 2 unread support items/u);
  assert.match(regular, />2<\/span>/u);
  assert.match(regular, /Payments, 4 pending reviews/u);
  assert.match(regular, /Publishing Approval, 3 pending approvals/u);
  const collapsed = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/support" }, createElement(AdminSidebarNavigation, { pathname: "/admin/support", counts: { paymentReviews: 125, publicationApprovals: 0, supportUnread: 125 }, collapsed: true })));
  assert.match(collapsed, />99\+<\/span>/u);
  assert.match(collapsed, /aria-label="Support Inbox, 125 unread support items"/u);
  assert.match(collapsed, /aria-label="Payments, 125 pending reviews"/u);
  assert.doesNotMatch(collapsed, /Publishing Approval, 0 pending approvals/u);
});

test("sidebar queue counts refresh on a timer, window focus, route changes, and queue updates",async()=>{
  const source=await readFile(new URL("./AdminLayout.tsx",import.meta.url),"utf8");
  assert.match(source,/window\.setInterval\(\(\) => void refresh\(\), 30_000\)/u);
  assert.match(source,/window\.addEventListener\("focus", refresh\)/u);
  assert.match(source,/\}, \[location\.pathname\]\)/u);
  assert.match(source,/admin-work-queue-updated/u);
  assert.doesNotMatch(source,/admin-support-read/u);
});

test("phones get an admin tab bar whose More button opens the full navigation drawer", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/payments" }, createElement(AdminTabBar, { pathname: "/admin/payments", counts: { paymentReviews: 2, supportUnread: 0 }, menuOpen: false, onOpenMenu: () => undefined })));
  assert.match(html, /<nav aria-label="Admin sections" class="portal-tabbar">/u);
  assert.match(html, /aria-current="page" class="portal-tabbar-item" href="\/admin\/payments"/u);
  assert.match(html, /2 waiting/u);
  assert.doesNotMatch(html, /0 waiting/u);
  assert.match(html, /aria-controls="admin-navigation-drawer" aria-expanded="false" aria-haspopup="dialog"[^>]*>.*More/u);
  const elsewhere = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/activity" }, createElement(AdminTabBar, { pathname: "/admin/activity", menuOpen: false, onOpenMenu: () => undefined })));
  assert.doesNotMatch(elsewhere, /aria-current="page"/u);
  assert.match(elsewhere, /data-active="true"/u);
});

test("customer More drawer animates both directions and all close paths share the same accessible close flow", async () => {
  const source = await readFile(new URL("./CustomerPortalLayout.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../../styles/global.css", import.meta.url), "utf8");
  assert.match(source, /aria-hidden="true" className="portal-drawer-backdrop[^\n]*onClick=\{closeDrawer\} tabIndex=\{-1\}/u, "backdrop click uses the animated close flow and stays out of the tab order");
  assert.match(source, /onClick=\{closeDrawer\} ref=\{drawerCloseRef\}/u, "the close button uses the same flow");
  assert.match(source, /event\.key === "Escape"[^\n]+closeDrawer\(\)/u, "Escape closes the modal drawer");
  assert.match(source, /onNavigate=\{closeDrawer\}/u, "navigation from the drawer closes it");
  assert.match(source, /return \(\) => window\.clearTimeout\(timer\);\s*\}, \[mobileOpen\]\)/u, "rapid reopen cancels the pending unmount");
  assert.match(source, /useEffect\(\(\) => \{ closeDrawer\(\); \}, \[location\.pathname, closeDrawer\]\)/u, "route changes close the drawer");
  assert.match(source, /data-open=\{mobileOpen\} inert=\{!mobileOpen\}/u, "the closing drawer cannot be used");
  assert.match(source, /role="dialog" tabIndex=\{-1\}/u);
  assert.match(source, /event\.key !== "Tab"/u, "focus remains trapped while the drawer is open or closing");
  assert.match(source, /getClientRects\(\)\.length/u, "focus returns to the visible opener even when it is fixed to the viewport");
  assert.match(css, /\.portal-drawer-layer \.portal-drawer \{ opacity: 0; transform: translateX\(-14px\); transition: transform/u);
  assert.match(css, /\.portal-drawer-backdrop \{ opacity: 0; transition: opacity/u);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.portal-drawer-layer, \.portal-drawer-backdrop, \.portal-drawer-layer \.portal-drawer \{ transition: none/u);
  assert.match(css, /\.portal-drawer \{[^}]*overflow: hidden auto/u, "drawer contents remain scrollable on short screens");
});
