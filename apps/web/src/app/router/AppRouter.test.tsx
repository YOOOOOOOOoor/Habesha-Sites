import assert from "node:assert/strict";
import fs from "node:fs";
import { readFile } from "node:fs/promises";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Navigate, StaticRouter, createRoutesFromChildren, matchRoutes } from "react-router";
import { AppRoutes, MovedPage, movedPath } from "@/app/router/AppRouter";
import { googleSignInErrorMessage } from "@/features/auth/signInProviders";
import { TEMPLATES_SECTION_STATE, homepageLocationAfterSectionScroll } from "@/features/marketing/marketingNavigation";
import { HomeLink, TemplatesSectionLink } from "@/features/marketing/home/homeUi";
import { test } from "node:test";
import { HomePage } from "@/routes/HomePage";
import { CustomerAccountNavigation } from "@/routes/CustomerAccountNavigation";
import { CustomerAuthContext, customerAuthStatusForError, type CustomerAuthStatus } from "@/app/providers/CustomerAuthContext";
import { AuthContext, type AuthContextValue } from "@/app/providers/AuthProvider";
import { CustomerPortalHeader, CustomerPortalNavigation } from "@/app/layouts/CustomerPortalLayout";
import { CustomerPortalButton, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalState as CustomerPortalStateView, CustomerPortalStatusBadge, CustomerPortalTable } from "@/components/CustomerPortalUI";
import { CustomerWebsiteCard } from "@/features/customer/CustomerWebsiteCard";
import { CustomerPortalContext, type CustomerPortalState } from "@/app/providers/CustomerPortalContext";
import { CustomerDashboardPage } from "@/routes/CustomerDashboardPage";
import { CustomerAuthPage, validateCustomerAuthFields } from "@/routes/CustomerAuthPage";
import { CustomerAnalyticsPage } from "@/routes/CustomerAnalyticsPage";
import { CustomerSupportPage } from "@/routes/CustomerSupportPage";
import { CustomerReviewsPage } from "@/routes/CustomerReviewsPage";
import { CustomerSignOutDialog } from "@/components/CustomerSignOutDialog";
import type { ConfirmationDialogProps } from "@/components/ConfirmationDialog";
import { confirmCustomerSignOut } from "@/features/customer/customerSignOut";

async function routeSource() {
  return readFile(new URL("./AppRouter.tsx", import.meta.url), "utf8");
}

function render(element: ReactNode, location: string, status: CustomerAuthStatus = "loading", adminStatus: AuthContextValue["status"] = "unauthenticated") {
  const auth = { status, refresh: async () => status, acceptSession() {}, updateIdentity() {}, clearSession() {} } as const;
  const admin = { status: adminStatus, refresh: async () => {}, login: async () => {}, logout: async () => {} } as AuthContextValue;
  return renderToStaticMarkup(createElement(StaticRouter, { location }, createElement(AuthContext.Provider, { value: admin }, createElement(CustomerAuthContext.Provider, { value: auth }, element))));
}

test("root route renders customer entry points without promoting administrator sign-in", async () => {
  const routes = await routeSource();
  const homepage = await readFile(new URL("../../routes/HomePage.tsx", import.meta.url), "utf8");
  const shell = await readFile(new URL("../../../index.html", import.meta.url), "utf8");
  assert.match(routes, /<Route index element=\{<HomePage \/>\}\s*\/>/u);
  const html = render(createElement(HomePage), "/", "unauthenticated");
  assert.match(html, /Build a website for/);
  assert.doesNotMatch(html, /data-glow-switch|Switch to (?:light|dark) mode|Ethio Sites/iu);
  assert.match(html, /href="\/register"/);
  assert.match(html, /href="\/login"/);
  assert.doesNotMatch(html, /href="\/site\/demo-cafe"/);
  assert.match(html, /Loading current plan features/u);
  assert.match(html, /Common <span class="lp-serif">questions\.<\/span>/u);
  assert.match(html, /<title>Habesha Sites — Websites for Ethiopian businesses<\/title>/u);
  assert.doesNotMatch(html, /Ethio Websites/u);
  assert.doesNotMatch(html, /No published customer examples are available to show yet/u);
  assert.doesNotMatch(html, /id="examples-heading"/u);
  assert.match(html, /aria-label="Main navigation"/u);
  assert.doesNotMatch(html, /<iframe/u, "SSR should not present the built-in fallback before the saved public design is loaded");
  // The design repeats the main action in the header and the hero; phones also get it in a sticky
  // bar that stays hidden (inert) until the hero's own button has scrolled away.
  assert.equal((html.match(/Create your website/gu) ?? []).length, 3);
  assert.match(html, /<div[^>]*class="lp-mcta"[^>]*aria-hidden="true"|<div[^>]*aria-hidden="true"[^>]*class="lp-mcta"/u);
  assert.doesNotMatch(html, /Already have an account\?|Explore features|Platform administrator|A simpler start for your business online|Create an account in minutes\. No technical skills needed/u);
  assert.doesNotMatch(html, /href="\/admin\/login"/u);
  assert.match(homepage, /handleMarketingAnchorClick\(event\.nativeEvent\)/u);
  const demo = await readFile(new URL("../../features/marketing/MarketingCafeDemo.tsx", import.meta.url), "utf8");
  assert.match(homepage, /<MarketingSiteHeader onHomepage/u);
  assert.match(homepage, /<HomeTemplates /u);
  assert.doesNotMatch(homepage, /<MarketingCafeDemo/u);
  assert.match(shell, /<meta name="description"/u);
  assert.match(shell, /property="og:title"/u);
});

test("the retired /templates gallery redirects to the homepage Templates section without a hash", () => {
  const routes = createRoutesFromChildren((AppRoutes({}) as { props: { children: ReactNode } }).props.children);
  for (const path of ["/templates", "/templates/"]) {
    const matches = matchRoutes(routes, path);
    const element = matches?.at(-1)?.route.element as { type?: unknown; props?: { to?: unknown; replace?: unknown; state?: unknown } } | undefined;
    assert.equal(element?.type, Navigate, `${path} renders a redirect`);
    assert.equal(element?.props?.to, "/", "the redirect lands on the bare homepage address");
    assert.deepEqual(element?.props?.state, { scrollToHomepageSection: "templates" });
    assert.equal(element?.props?.replace, true, "the redirect replaces /templates in history");
  }
  // Template previews keep their own page.
  const preview = matchRoutes(routes, "/templates/cafe-bakery/butter-crumb");
  assert.notEqual((preview?.at(-1)?.route.element as { type?: unknown } | undefined)?.type, Navigate);
});

test("after scrolling to the Templates section the homepage address is just / (query kept)", () => {
  // Server 301 and direct visits arrive as /#templates; the hash is removed.
  assert.deepEqual(homepageLocationAfterSectionScroll({ search: "", hash: "#templates", fromState: false }), { pathname: "/", search: "", hash: "" });
  assert.deepEqual(homepageLocationAfterSectionScroll({ search: "?utm_source=old-link", hash: "#templates", fromState: false }), { pathname: "/", search: "?utm_source=old-link", hash: "" });
  assert.deepEqual(homepageLocationAfterSectionScroll({ search: "", hash: "#examples", fromState: false }), { pathname: "/", search: "", hash: "" });
  // Templates links (and the client redirect) arrive with router state, which is cleared.
  assert.deepEqual(homepageLocationAfterSectionScroll({ search: "", hash: "", fromState: true }), { pathname: "/", search: "", hash: "" });
  // Other section hashes are left as they are.
  assert.equal(homepageLocationAfterSectionScroll({ search: "", hash: "#pricing", fromState: false }), undefined);
  assert.equal(homepageLocationAfterSectionScroll({ search: "", hash: "", fromState: false }), undefined);
});

test("Templates links are real links to / that carry no hash", () => {
  assert.deepEqual(TEMPLATES_SECTION_STATE, { scrollToHomepageSection: "templates" });
  for (const location of ["/", "/templates/cafe-bakery/butter-crumb"]) {
    const html = render(createElement("div", null,
      createElement(TemplatesSectionLink, null, "All templates"),
      createElement(HomeLink, { destination: "#templates", children: "See templates" }),
      createElement(HomeLink, { destination: "#examples", children: "Old link" })), location);
    assert.equal((html.match(/href="\/"/gu) ?? []).length, 3, location);
    assert.doesNotMatch(html, /#templates|#examples/u, location);
  }
  const homepage = render(createElement(HomePage), "/", "unauthenticated");
  assert.doesNotMatch(homepage, /href="[^"]*#(templates|examples)"/u, "no homepage link puts a Templates hash in the address bar");
  const preview = fs.readFileSync(new URL("../../routes/TemplatePreviewPage.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(preview, /\/#templates|to="\/templates"/u);
  assert.equal((preview.match(/state=\{TEMPLATES_SECTION_STATE\} to="\/"/gu) ?? []).length, 6, "every preview link back to the gallery scrolls without a hash");
});

test("customer navigation shows sign-in and registration only when logged out", () => {
  const html = render(createElement(CustomerAccountNavigation, { status: "unauthenticated" }), "/");
  assert.match(html, /Sign in/u);
  assert.match(html, /Get started/u);
  assert.doesNotMatch(html, /Dashboard/u);
});

test("authenticated homepage navigation shows one dashboard link and no sign-in or registration links", () => {
  const html = render(createElement(HomePage), "/", "authenticated");
  assert.equal((html.match(/href="\/customer\/dashboard"/gu) ?? []).length, 1, "the visible account navigation exposes one dashboard destination");
  assert.match(html, /Dashboard/u);
  assert.match(html, /Dashboard/u);
  assert.doesNotMatch(html, /href="\/customer\/(?:login|register)"/u);
});

test("homepage CTA preserves signup for guests, shows the customer dashboard when signed in, and respects admin routing",()=>{
  const guest=render(createElement(HomePage),"/","unauthenticated","unauthenticated");
  assert.match(guest,/Create your website/u);
  assert.match(guest,/Create an account/u);
  assert.match(guest,/href="\/register"/u);
  const customer=render(createElement(HomePage),"/","authenticated","unauthenticated");
  assert.match(customer,/Dashboard/u);
  assert.match(customer,/href="\/customer\/dashboard"/u);
  const admin=render(createElement(HomePage),"/","unauthenticated","authenticated");
  assert.match(admin,/href="\/admin"/u);
  assert.doesNotMatch(admin,/href="\/customer\/dashboard"/u);
});

test("session loading hides auth navigation and expired sessions return to logged-out links", () => {
  const loading = render(createElement(HomePage), "/", "loading");
  assert.doesNotMatch(loading, /Sign in|Get started|Dashboard/u);
  const expiredStatus = customerAuthStatusForError(Object.assign(new Error("Expired"), { status: 401 }));
  assert.equal(expiredStatus, "unauthenticated");
  const loggedOut = render(createElement(CustomerAccountNavigation, { status: expiredStatus }), "/");
  assert.match(loggedOut, /Sign in/u);
  assert.match(loggedOut, /Get started/u);
  const expiredHomepage=render(createElement(HomePage),"/",expiredStatus,"unauthenticated");
  assert.match(expiredHomepage,/Create an account/u);
  // Feature copy may mention creating an account; no account link or button may show until the session is known.
  assert.doesNotMatch(loading,/<(?:a|button)[^>]*>Create an account<|href="\/customer\/(?:register|login|dashboard)"[^>]*>(?!Create your website)|href="\/admin"/u);
});

test("dashboard account action points to the customer dashboard", () => {
  const html = render(createElement(CustomerAccountNavigation, { status: "authenticated" }), "/");
  assert.match(html, /href="\/customer\/dashboard"/u);
});

test("authenticated administrator homepage navigation points only to the platform dashboard", () => {
  const html = render(createElement(HomePage), "/", "error", "authenticated");
  assert.equal((html.match(/href="\/admin"/gu) ?? []).length, 1, "the visible account navigation exposes one platform dashboard destination");
  assert.doesNotMatch(html, /href="\/customer\/dashboard"|href="\/(?:customer\/)?(?:login|register)"/u);
  assert.match(html, /Dashboard/u);
});

test("customer registration/login routes and separate administrator login are declared", async () => {
  const routes = await routeSource();
  const authPage = await readFile(new URL("../../routes/CustomerAuthPage.tsx", import.meta.url), "utf8");
  assert.match(routes, /path="register" element=\{<CustomerAuthPage mode="register" \/>\}/u);
  assert.match(routes, /path="login" element=\{<CustomerAuthPage mode="login" \/>\}/u);
  assert.match(routes, /path="customer\/activate" element=\{<CustomerActivationPage \/>\}/u);
  const activationPage = await readFile(new URL("../../routes/CustomerActivationPage.tsx", import.meta.url), "utf8");
  assert.match(activationPage, /window\.history\.replaceState/u);
  assert.match(activationPage, /apiClient\.post\("\/customer\/activate"/u);
  assert.match(activationPage, /minLength=\{12\}/u);
  assert.match(routes, /path="customer\/onboarding" element=\{<CustomerOnboardingPage \/>\}/u);
  assert.match(routes, /path="customer\/dashboard" element=\{<CustomerDashboardPage \/>\}/u);
  assert.match(routes, /path="customer\/account" element=\{<CustomerAccountPage \/>\}/u);
  assert.match(routes, /path="customer\/settings" element=\{<CustomerAccountPage showAppearance \/>\}/u);
  assert.match(routes, /path="customer\/subscription" element=\{<CustomerSubscriptionPage \/>\}/u);
  assert.doesNotMatch(routes, /path="customers\/new"/u);
  assert.match(routes, /path="customer\/invitations" element=\{<CustomerInvitationPage \/>\}/u);
  assert.match(routes, /path="customer\/owner-invitations" element=\{<CustomerOwnerInvitationPage \/>\}/u);
  assert.match(routes, /path="customer\/notifications" element=\{<CustomerNotificationsPage \/>\}/u);
  assert.match(routes, /path="customer\/support" element=\{<CustomerSupportPage \/>\}/u);
  assert.match(routes, /path="customer\/websites\/:websiteId\/analytics" element=\{<WebsiteAnalyticsPage \/>\}/u);
  assert.match(routes, /path="customer\/websites\/:websiteId\/reviews" element=\{<WebsiteReviewsPage \/>\}/u);
  assert.match(routes, /path="support\/\*" element=\{<AdminSupportPage \/>\}/u);
  assert.match(routes, /path="customer\/websites\/:websiteId\/team" element=\{<WebsiteTeamPage \/>\}/u);
  assert.match(routes, /path="customer\/forgot-password" element=\{<CustomerPasswordRecoveryPage mode="request" \/>\}/u);
  assert.match(routes, /path="customer\/reset-password" element=\{<CustomerPasswordRecoveryPage mode="reset" \/>\}/u);
  assert.match(routes, /path="gentesyor\/login" element=\{<AdminLoginPage \/>\}/u);
  assert.doesNotMatch(routes, /path="admin\/login"/u);
  assert.match(routes, /path="site\/:slug\/\*"/u);
  assert.match(authPage, /Create your account/);
  assert.match(authPage, /customer-name/);
  assert.match(authPage, /customer-email/);
  assert.match(authPage, /Sign in to edit, preview and publish your website/);
  assert.match(authPage, /customer-password/);
  assert.match(authPage, /Forgot password\?/u);
  for(const mode of ["login","register"] as const){
    const html=render(createElement(CustomerAuthPage,{mode}),mode==="login"?"/login":"/register");
    assert.doesNotMatch(html,/Platform administrator sign-in|Your business online, simply|Secure sign-in with your private customer account/u);
    assert.match(html,/customer-email/u);assert.match(html,/customer-password/u);
    assert.match(html,mode==="login"?/Forgot password\?/u:/Create your account/u);
  }
  assert.match(authPage,/apiClient\.post\(registering \? "\/customer\/register" : "\/customer\/login"/u);
});

test("Owner invitation registration binds invite identity and redirects accepted customers to the dashboard", async () => {
  const routes = await routeSource();
  const invitationPage = await readFile(new URL("../../routes/CustomerOwnerInvitationPage.tsx", import.meta.url), "utf8");
  const authPage = await readFile(new URL("../../routes/CustomerAuthPage.tsx", import.meta.url), "utf8");
  assert.match(routes, /path="customer\/owner-invitations" element=\{<CustomerOwnerInvitationPage \/>\}/u);
  assert.match(invitationPage, /readOnly value=\{invitation\.displayName\}/u);
  assert.match(invitationPage, /readOnly value=\{invitation\.email\}/u);
  assert.match(invitationPage, /acceptOwnerInvitationAsNewCustomer\(\{token,password,confirmPassword\}\)/u);
  assert.equal((invitationPage.match(/navigate\("\/customer\/dashboard",\{replace:true\}\)/gu) ?? []).length, 2);
  assert.match(authPage, /primaryOwnerInvitationEmail/u);
  assert.match(authPage, /readOnly=\{Boolean\(primaryOwnerInvitationEmail\)\}/u);
});

test("admin customer pages reflect website ownership and do not recreate combined account/site creation", async () => {
  const list = await readFile(new URL("../../routes/AdminCustomersPage.tsx", import.meta.url), "utf8");
  const detail = await readFile(new URL("../../routes/AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  const adminApi = await readFile(new URL("../../features/admin/adminApi.ts", import.meta.url), "utf8");
  const routes = await routeSource();
  assert.match(list, /Search customers/u);
  assert.match(list, /subscriptionState/u);
  assert.match(list, /accountStatus/u);
  assert.match(list, /trialState/u);
  assert.match(list, /Reset filters/u);
  assert.match(list, /customer.memberWebsiteCount/u);
  assert.match(list, /pageSize/u);
  assert.match(list, /Add Customer/u);
  assert.match(list, /createAdminCustomer/u);
  assert.match(list, /debouncedQuery/u);
  assert.match(detail, /Owned websites/u);
  assert.match(detail, /Editor and Viewer memberships/u);
  assert.match(detail, /Customer account plan/u);
  assert.match(detail, /transactionReference/u);
  assert.match(detail, /fetchAdminCustomerActivity/u);
  assert.doesNotMatch(detail, /ownership transfer|transfer ownership/iu);
  assert.doesNotMatch(adminApi, /createAdminCustomerWithWebsite|\/admin\/customers\/provision/u);
  assert.doesNotMatch(routes, /path="customers\/new"/u);
});

test("admin and customer routes reuse the same website editor and customer settings are membership guarded", async () => {
  const routes = await routeSource();
  assert.match(routes, /path="customer\/websites\/:websiteId\/editor" element=\{<WebsiteContentEditorPage \/>\}/u);
  assert.match(routes, /path="websites\/:websiteId\/editor" element=\{<WebsiteContentEditorPage \/>\}/u);
  assert.match(routes, /path="customer\/websites\/:websiteId\/settings" element=\{<WebsiteSettingsPage \/>\}/u);
  assert.match(routes, /path="plans" element=\{<Navigate replace to="\/admin\/subscriptions\?tab=plans" \/>\}/u);
  assert.match(routes, /path="homepage\/platform-configuration" element=\{<Navigate replace to="\/admin\/subscriptions\?tab=plans" \/>\}/u);
  assert.match(routes, /path="subscriptions" element=\{<AdminSubscriptionsPage \/>\}/u);
  assert.match(routes, /path="analytics" element=\{<AdminAnalyticsPage \/>\}/u);
  const card = await readFile(new URL("../../features/customer/CustomerWebsiteCard.tsx", import.meta.url), "utf8");
  assert.match(card, /to=\{`\/customer\/websites\/\$\{encodeURIComponent\(website\.id\)\}\/editor`\}/u);
  assert.match(card, /access\.website\.status === "publicly_accessible"/u);
});

test("admin customer details use a dedicated route and expose customer-management sections", async () => {
  const routes = await routeSource();
  const detail = await readFile(new URL("../../routes/AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  assert.match(routes, /path="customers\/:customerId" element=\{<AdminCustomerDetailPage \/>\}/u);
  for (const section of ["overview", "websites", "subscription", "payments", "activity"]) assert.match(detail, new RegExp(`id: "${section}"`, "u"));
  assert.match(detail, /aria-label="Customer summary and sections"/u);
  assert.match(detail, /lg:sticky lg:top-20/u);
  assert.match(detail, /lg:sticky lg:top-20/u);
  assert.match(detail, /aria-current=\{section === item\.id \? "page"/u);
  assert.match(detail, /\?section=\$\{item\.id\}/u);
  assert.match(detail, /customer\.createdAt/u);
  assert.match(detail, /event\.trial\.expiresAt/u);
  assert.match(detail, /Customer not found/u);
  assert.match(detail, /Customer details could not be loaded/u);
  assert.match(detail, /Loading customer/u);
  assert.match(detail, /No subscription history has been recorded\./u);
  assert.match(detail, /No digital payment requests\./u);
  assert.match(detail, /fetchAdminCustomerSubscriptionHistory/u);
  assert.match(detail, /recordAdminCashPayment/u);
  assert.match(detail, /fetchAdminCustomer\(customerId\)/u);
});

test("admin website creation reviews an unassigned draft and reports duplicate slugs with an error toast", async () => {
  const createPage = await readFile(new URL("../../routes/CreateWebsitePage.tsx", import.meta.url), "utf8");
  const websiteList = await readFile(new URL("../../routes/WebsitesPage.tsx", import.meta.url), "utf8");
  assert.match(createPage, /Review website details/u);
  assert.match(createPage, /no customer account or Owner assigned/u);
  assert.match(createPage, /notify\.error\("That address is already in use\. Choose another\."\)/u);
  assert.match(createPage, /setStep\(\(current\) => current === 3 \? 2 : 1\)/u);
  assert.match(websiteList, /Unassigned/u);
  assert.match(websiteList, /pending_approval/u);
  assert.match(websiteList, /Preview \/ edit/u);
});

test("customer portal header contains only brand and notifications", () => {
  const html = render(createElement(CustomerPortalHeader, { unreadCount: 3 }), "/customer/dashboard");
  assert.match(html, /Habesha Sites/u);
  assert.match(html, /href="\/customer\/notifications"/u);
  assert.match(html, /3/u);
  assert.doesNotMatch(html, /Support|Account Settings/u);
});

test("customer navigation groups workspace, communication, and account destinations", () => {
  const props = { pathname: "/customer/dashboard", onSignOut() {} };
  const html = render(createElement(CustomerPortalNavigation, { ...props, unreadCount: 2 }), "/customer/dashboard");
  assert.match(html, /Workspace/u);
  assert.match(html, /Communication/u);
  assert.match(html, /Account/u);
  assert.match(html, /Overview/u);
  assert.match(html, /Notifications/u);
  assert.match(html, /Support/u);
  assert.match(html, /Team &amp; Invitations/u);
  assert.match(html, />Analytics</u);
  assert.doesNotMatch(html, /Premium required|>Premium</u);
  assert.match(html, /aria-current="page"/u);
  assert.match(html, /2/u);
  assert.match(html, /Sign Out/u);
  const analytics = render(createElement(CustomerPortalNavigation, { ...props }), "/customer/analytics");
  assert.doesNotMatch(analytics, /Analytics, Premium required|>Premium</u);
  assert.match(analytics, /aria-current="page"/u);
  const collapsed = render(createElement(CustomerPortalNavigation, { ...props, collapsed: true }), "/customer/dashboard");
  assert.match(collapsed, /<span class="sr-only">Overview<\/span>/u);
  assert.match(collapsed, /data-tip="Websites"/u);
  assert.match(render(createElement(CustomerPortalNavigation, { ...props, pathname: "/customer/support/abc" }), "/customer/support/abc"), /aria-current="page"[^>]*aria-label="Support"|aria-label="Support"[^>]*aria-current="page"/u);
});

test("customer portal shared primitives use the theme tokens and semantic status variants", () => {
  const html = render(createElement("div", null,
    createElement(CustomerPortalPageHeader, { eyebrow: "Workspace", title: "Websites", description: "Manage your sites." }),
    createElement(CustomerPortalCard, null, "Card content"),
    createElement(CustomerPortalButton, { variant: "outline" }, "Secondary action"),
    createElement(CustomerPortalStatusBadge, { tone: "success" }, "Published"),
    createElement(CustomerPortalStateView, { kind: "empty", title: "No websites" }, "Create your first site."),
    createElement(CustomerPortalTable, { caption: "Team members" }, createElement("tbody", null, createElement("tr", null, createElement("td", null, "Owner"))))
  ), "/customer/dashboard");
  assert.match(html, /text-foreground/u);
  assert.match(html, /border-border bg-card/u);
  assert.match(html, /border-transparent bg-success-soft text-success/u);
  assert.match(html, /customer-portal-table-wrap/u);
  assert.match(html, /aria-live|No websites/u);
});

test("customer support page uses the shared content area and has a clear inbox empty/loading interface", () => {
  const portal: CustomerPortalState = { needsFirstWebsite: false, notifications: [], unreadSupport: false, loading: false, retry() {}, refreshNotifications: async () => {} };
  const html = render(createElement(CustomerPortalContext.Provider, { value: portal }, createElement(CustomerSupportPage)), "/customer/support");
  assert.match(html, /Support Center/u);
  assert.match(html, /Get help from the Habesha Sites team/u);
  assert.match(html, /New request/u);
  assert.match(html, /Your requests/u);
  assert.match(html, /Loading requests/u);
  assert.doesNotMatch(html, /href="\/customer\/dashboard"/u);
});

test("customer reviews is a read-only overview of website reviews", () => {
  const portal = { notifications: [], unreadSupport: false, loading: false, retry() {}, refreshNotifications: async () => {}, entitlements: { features: [{ key: "customer_reviews", value: true }] }, dashboard: { websites: [] } } as unknown as CustomerPortalState;
  const html = render(createElement(CustomerPortalContext.Provider, { value: portal }, createElement(CustomerReviewsPage)), "/customer/reviews");
  assert.match(html, /Visitor reviews/u);
  assert.doesNotMatch(html, /Saved testimonials/u);
  assert.doesNotMatch(html, /Add a review|Customer name|Rating<select|Photo \(optional\)|Delete/u);
});

test("sign-out confirmation cancel keeps the session and confirm performs logout before clearing and navigating", async () => {
  let signedIn = true;
  let open = true;
  const calls: string[] = [];
  const actions = {
    async logout() { calls.push("logout"); },
    clearSession() { signedIn = false; calls.push("clear"); },
    navigate() { calls.push("navigate"); },
  };
  let confirmTask = Promise.resolve();
  const dialog = CustomerSignOutDialog({
    onCancel() { if (open) open = false; },
    onConfirm() { confirmTask = confirmCustomerSignOut(actions); },
  });
  const props = dialog.props as ConfirmationDialogProps;
  const html = render(createElement(CustomerSignOutDialog, { onCancel: props.onCancel, onConfirm: props.onConfirm }), "/customer/dashboard");
  assert.match(html, /role="alertdialog"/u);
  assert.match(html, />Cancel</u);
  assert.match(html, />Sign Out</u);
  props.onCancel();
  assert.equal(open, false);
  assert.equal(signedIn, true);
  assert.deepEqual(calls, []);
  props.onConfirm();
  await confirmTask;
  assert.equal(signedIn, false);
  assert.deepEqual(calls, ["logout", "clear", "navigate"]);
});

test("customer website cards preserve owner, editor, and viewer actions", async () => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "http://localhost:5173" } } });
  const base = { id: "website-1", slug: "mooli", businessName: "Mooli", published: true, lifecycleState: "active", updatedAt: "2026-01-01T00:00:00.000Z", publishedAt: "2026-01-01T00:00:00.000Z", access: { account: { status: "paid_active", subscriptionExpiresAt: "2027-01-01T00:00:00.000Z", graceEndsAt: null, trialExpiresAt: null }, website: { status: "publicly_accessible", expiresAt: null }, editing: { available: true, reason: "available" }, publishing: { available: true, reason: "available" } } };
  const owner = render(createElement(CustomerWebsiteCard, { website: { ...base, membershipRole: "owner" } as never }), "/");
  assert.match(owner, /aria-label="Website actions for Mooli"/u);
  const editor = render(createElement(CustomerWebsiteCard, { website: { ...base, membershipRole: "editor" } as never }), "/");
  assert.match(editor, /aria-label="Website actions for Mooli"/u);
  const viewer = render(createElement(CustomerWebsiteCard, { website: { ...base, membershipRole: "viewer" } as never }), "/");
  assert.match(viewer, /aria-label="Website actions for Mooli"/u);
  const cardSource = await readFile(new URL("../../features/customer/CustomerWebsiteCard.tsx", import.meta.url), "utf8");
  assert.match(cardSource, /hasPrimaryAccess && <Link[\s\S]*?guidance\.actions\.editWebsite/u);
  // "Edit website" leads the card's management links, before Settings, Team, Analytics and Reviews.
  assert.match(owner, /aria-label="Manage Mooli"[\s\S]*?href="\/customer\/websites\/website-1\/editor"[^>]*>[\s\S]*?Edit website[\s\S]*?Settings[\s\S]*?Team[\s\S]*?Analytics[\s\S]*?Reviews/u);
  assert.match(editor, /Edit website/u, "editors can open the editor too");
  assert.match(cardSource, /!hasPrimaryAccess && hasViewerAccess && <Link[\s\S]*?View website/u);
  assert.match(cardSource, /\{canManage && <>[\s\S]*?Settings[\s\S]*?Team[\s\S]*?Analytics[\s\S]*?Reviews/u);
});

test("customer website cards explain coverage, access restrictions, and API-provided dates", () => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "http://localhost:5173" } } });
  const base = { id: "website-1", slug: "mooli", businessName: "Mooli", published: true, lifecycleState: "active", updatedAt: "2026-01-01T00:00:00.000Z", publishedAt: "2026-01-01T00:00:00.000Z", access: { account: { status: "paid_grace", subscriptionExpiresAt: "2026-01-01T00:00:00.000Z", graceEndsAt: "2026-01-08T00:00:00.000Z", trialExpiresAt: null }, website: { status: "account_expiry_suspension", expiresAt: "2027-01-01T00:00:00.000Z" }, editing: { available: false, reason: "paid_grace" }, publishing: { available: false, reason: "paid_grace" } } };
  const html = render(createElement(CustomerWebsiteCard, { website: { ...base, membershipRole: "owner" } as never }), "/");
  assert.match(html, /Paid grace period/u);
  assert.match(html, /Unavailable because account coverage ended/u);
  assert.match(html, /Editing is paused during the paid grace period/u);
  assert.match(html, /Publishing is paused during the paid grace period/u);
  assert.match(html, /Grace period ends/u);
  assert.match(html, /Website expiry/u);
  assert.doesNotMatch(html, /Edit website/u);
});

test("Free-plan owners can select analytics for each owned website while Editors do not gain card access", () => {
  const state: CustomerPortalState = { needsFirstWebsite: false, dashboard: { websites: [
    { id: "site-a", slug: "mooli", businessName: "Mooli", membershipRole: "owner" },
    { id: "site-b", slug: "coffee-house", businessName: "Coffee House", membershipRole: "owner" },
    { id: "site-c", slug: "partner", businessName: "Partner", membershipRole: "editor" },
  ] } as never, entitlements: { planKey: "free", planName: "Free", features: [{ key: "visitor_analytics", value: false }] } as never, notifications: [], unreadSupport: false, loading: false, retry() {}, refreshNotifications: async () => {} };
  const html = render(createElement(CustomerPortalContext.Provider, { value: state }, createElement(CustomerAnalyticsPage)), "/customer/analytics");
  assert.match(html, /Mooli/u);
  assert.match(html, /Coffee House/u);
  assert.match(html, /href="\/customer\/websites\/site-a\/analytics"/u);
  assert.match(html, /href="\/customer\/websites\/site-b\/analytics"/u);
  assert.doesNotMatch(html, /Partner/u);
  assert.doesNotMatch(html, /Premium feature/u);
});

test("customer dashboard shows loading and retryable error states", () => {
  const portal: CustomerPortalState = { needsFirstWebsite: false, notifications: [], unreadSupport: false, loading: true, retry() {}, refreshNotifications: async () => {} };
  const loading = render(createElement(CustomerPortalContext.Provider, { value: portal }, createElement(CustomerDashboardPage)), "/customer/dashboard");
  assert.match(loading, /Loading your workspace/u);
  const failed = render(createElement(CustomerPortalContext.Provider, { value: { ...portal, loading: false, dashboardError: "Your website overview could not be loaded." } }, createElement(CustomerDashboardPage)), "/customer/dashboard");
  assert.match(failed, /Your overview is unavailable/u);
  assert.match(failed, /Try again/u);
});

test("notification errors do not also render the caught-up empty state", async () => {
  const page = await readFile(new URL("../../routes/CustomerNotificationsPage.tsx", import.meta.url), "utf8");
  assert.match(page, /!error\s*&&\s*<section aria-label="Notification list"/u);
});

test("old customer sign-in paths redirect to /login and /register, keeping the query string", async () => {
  const routes = createRoutesFromChildren((AppRoutes({}) as { props: { children: ReactNode } }).props.children);
  for (const [path, to] of [["/customer/login", "/login"], ["/customer/register", "/register"]] as const) {
    const element = matchRoutes(routes, path)?.at(-1)?.route.element as { type?: unknown; props?: { to?: string } } | undefined;
    assert.equal(element?.type, MovedPage, path);
    assert.equal(element?.props?.to, to, path);
  }
  assert.equal(movedPath("/login", { search: "?next=%2Fcustomer%2Fbilling", hash: "#top" }), "/login?next=%2Fcustomer%2Fbilling#top");
  for (const path of ["/customer/forgot-password", "/customer/reset-password", "/customer/activate", "/customer/invitations", "/customer/owner-invitations"]) {
    assert.notEqual((matchRoutes(routes, path)?.at(-1)?.route.element as { type?: unknown } | undefined)?.type, MovedPage, `${path} keeps working`);
  }
});

test("/admin/login and admin pages for visitors show the normal not-found page, never an admin sign-in redirect", () => {
  for (const path of ["/admin/login", "/admin", "/admin/customers"]) {
    const html = render(createElement(AppRoutes), path, "unauthenticated", "unauthenticated");
    assert.match(html, /Page not found/u, path);
    assert.doesNotMatch(html, /gentesyor|admin-password/u, path);
  }
  assert.match(render(createElement(AppRoutes), "/admin/login", "unauthenticated", "authenticated"), /Page not found/u, "the old path is gone even for administrators");
  const adminLogin = render(createElement(AppRoutes), "/gentesyor/login", "unauthenticated", "unauthenticated");
  assert.match(adminLogin, /id="admin-email"/u);
  assert.match(adminLogin, /id="admin-password"/u);
  assert.doesNotMatch(adminLogin, /Continue with Google|Habesha Sites home|Create an account/u, "plain administrator sign-in: no Google, no marketing");
});

test("no public page or link points at the administrator sign-in path", async () => {
  const html = render(createElement(HomePage), "/", "unauthenticated");
  const login = render(createElement(CustomerAuthPage, { mode: "login", initialProviders: { google: true } }), "/login", "unauthenticated");
  for (const page of [html, login]) assert.doesNotMatch(page, /gentesyor|admin\/login/u);
  for (const file of ["../../features/marketing/home/MarketingSiteHeader.tsx", "../../features/marketing/home/MarketingSiteFooter.tsx", "../../routes/CustomerAuthPage.tsx", "../../routes/NotFoundPage.tsx", "../../routes/AdminRoute.tsx"]) {
    assert.doesNotMatch(await readFile(new URL(file, import.meta.url), "utf8"), /gentesyor/u, file);
  }
  const layout = await readFile(new URL("../layouts/AdminLayout.tsx", import.meta.url), "utf8");
  assert.match(layout, /navigate\("\/gentesyor\/login", \{ replace: true \}\)/u, "admin sign-out goes to the administrator sign-in");
});

test("the Continue with Google button shows only when the server offers Google sign-in", () => {
  for (const mode of ["login", "register"] as const) {
    const path = `/${mode}`;
    const hidden = render(createElement(CustomerAuthPage, { mode, initialProviders: { google: false } }), path, "unauthenticated");
    assert.doesNotMatch(hidden, /Continue with Google/u);
    assert.doesNotMatch(hidden, /au-divider/u);
    assert.doesNotMatch(render(createElement(CustomerAuthPage, { mode }), path, "unauthenticated"), /Continue with Google/u, "hidden until the server answers");
    const shown = render(createElement(CustomerAuthPage, { mode, initialProviders: { google: true } }), path, "unauthenticated");
    assert.match(shown, new RegExp(`href="/api/v1/auth/google/start\\?intent=${mode}"`, "u"));
    assert.match(shown, /Continue with Google/u);
    assert.match(shown, /class="au-divider">or</u);
    assert.ok(shown.indexOf("Continue with Google") < shown.indexOf("customer-email"), "Google first, then the email form");
  }
});

test("Google sign-in errors returned to /login read as friendly messages", () => {
  const html = render(createElement(CustomerAuthPage, { mode: "login", initialProviders: { google: true } }), "/login?error=google_unverified", "unauthenticated");
  assert.match(html, /role="alert"/u);
  assert.match(html, /email address isn’t verified/u);
  for (const [code, text] of [["google_cancelled", /cancelled/u], ["google_suspended", /suspended/u], ["unknown_code", /could not be completed/u]] as const) {
    assert.match(googleSignInErrorMessage(`?error=${code}`) ?? "", text, code);
  }
  assert.equal(googleSignInErrorMessage(""), undefined);
});

test("customer sign-in forms are labelled, validate each field, and offer a password visibility toggle", () => {
  const html = render(createElement(CustomerAuthPage, { mode: "register", initialProviders: { google: false } }), "/register", "unauthenticated");
  for (const id of ["customer-name", "customer-email", "customer-password"]) assert.match(html, new RegExp(`<label class="au-label" for="${id}">`, "u"), id);
  assert.match(html, /aria-label="Show password"/u);
  assert.match(html, /aria-pressed="false"/u);
  assert.match(html, /aria-controls="customer-password"/u);
  assert.match(html, /autoComplete="new-password"|autocomplete="new-password"/u);
  assert.deepEqual(validateCustomerAuthFields("register", { displayName: " ", email: "nope", password: "short" }), {
    name: "Enter your name.", email: "Enter a valid email address, like name@example.com.", password: "Use at least 12 characters.",
  });
  assert.deepEqual(validateCustomerAuthFields("login", { displayName: "", email: "a@b.co", password: "" }), { password: "Enter your password." });
  assert.deepEqual(validateCustomerAuthFields("login", { displayName: "", email: "a@b.co", password: "x" }), {});
});


