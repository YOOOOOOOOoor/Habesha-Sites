import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PLAN_ENTITLEMENT_FEATURES, type CustomerSubscriptionHistoryResponse, type CustomerSubscriptionSummary, type PaymentRequest, type PlanChangeRequest, type PublicPlanInformation } from "@habesha/contracts";
import { CustomerSubscriptionHistoryTimeline, CustomerSubscriptionLoadState, CustomerSubscriptionOverview, PaymentHistory, PlanChangeRequestHistory, PlanComparison, SubscriptionLifecycleControls, pricesForBillingPeriod } from "./CustomerSubscriptionPage.js";
import { availableRenewalBillingPeriods, canCancelScheduledDowngrade, canCancelSubscription, canReactivateSubscription, canScheduleDowngrade, eligibleDowngradePlanKeys, hasPendingScheduledDowngrade, runRenewalBillingPeriodAction, runScheduledDowngradeAction, runSingleFlightAction, runSubscriptionLifecycleAction, selectedRenewalBillingPeriod } from "@/features/customer/subscriptionLifecycleControls";

const id = "00000000-0000-4000-8000-000000000001";
const registeredFeatures = PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: key === "website_limit" ? 2 : key === "team_member_limit" ? null : valueType === "boolean" ? true : 10, source: "plan" as const, operational: true }));
const summary: CustomerSubscriptionSummary = {
  currentPlan: { planKey: "basic", planName: "Professional", planType: "paid_tier", assignedAt: "2026-01-01T00:00:00.000Z" },
  trial: { state: "none", startedAt: null, expiresAt: null, endedAt: null, durationDays: null, planKey: null, configurationVersionId: null },
  subscription: { status: "active", billingModel: "monthly", billingPeriod: "monthly", renewalBillingPeriod: "monthly", startedAt: "2026-02-01T00:00:00.000Z", expiresAt: "2026-03-01T00:00:00.000Z", cancellationScheduled: false, cancellationEffectiveAt: null, scheduledDowngradePlanKey: null, scheduledDowngradeAt: null },
  entitlements: { planKey: "basic", planName: "Professional", features: registeredFeatures, resolvedAt: "2026-02-01T00:00:00.000Z" },
  usage: { websites: 1, perWebsite: [{ websiteId: id, slug: "ada-cafe", menuItems: 4, menuCategories: 2, galleryImages: 3, teamMembers: { members: 1, pendingInvitations: 0, used: 1, limit: 5 } }] },
};

const features: PublicPlanInformation["features"] = PLAN_ENTITLEMENT_FEATURES.map(({ key, label, description, valueType, operational }) => ({ key, label, description, valueType, operational }));
const plans: PublicPlanInformation["plans"] = (["free", "basic", "premium"] as const).map((planKey) => ({ planKey, displayName: planKey === "free" ? "Essential" : planKey === "basic" ? "Professional" : "Business Plus", isActive: true, features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: key === "website_limit" ? planKey === "premium" ? null : 1 : key === "team_member_limit" ? null : valueType === "boolean" ? planKey === "premium" : 10 })) }));
const information: PublicPlanInformation = {
  features, plans,
  pricing: [
    { planKey: "free", currency: "ETB", billingPeriod: "monthly", amount: 0 },
    { planKey: "free", currency: "ETB", billingPeriod: "annual", amount: 0 },
    { planKey: "basic", currency: "ETB", billingPeriod: "monthly", amount: 100, promotion: { id, name: "Launch offer", planKey: "basic", billingPeriod: "monthly", status: "active", percentage: 15, baseAmount: 100, discountAmount: 15, finalAmount: 85, startsAt: "2026-01-01T00:00:00.000Z", endsAt: "2026-03-01T00:00:00.000Z" } },
    { planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 1000, upcomingPromotions: [{ id: "00000000-0000-4000-8000-000000000002", name: "Spring offer", planKey: "basic", billingPeriod: "annual", status: "scheduled", percentage: 20, baseAmount: 1000, startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2027-01-01T00:00:00.000Z" }] },
    { planKey: "premium", currency: "ETB", billingPeriod: "manual", amount: 5000 },
  ],
};

type HistoryEvent = CustomerSubscriptionHistoryResponse["events"][number];
function historyEvent(overrides: Partial<HistoryEvent> & Pick<HistoryEvent, "id" | "eventType" | "status" | "occurredAt" | "description">): HistoryEvent {
  return { source: "subscription_event", effectiveAt: null, detail: null, planKey: null, planName: null, billingPeriod: null, previousPlanKey: null, newPlanKey: null, subscriptionPeriod: null, trial: null, ...overrides };
}

function comparison(period: "monthly" | "yearly" = "monthly") {
  return renderToStaticMarkup(createElement(PlanComparison, { information, currentPlanKey: summary.currentPlan.planKey, currentEntitlements: summary.entitlements, period, onPeriodChange: () => undefined, activeRequest: false, busy: false, onChangePlan: () => undefined }));
}

test("overview uses the canonical subscription summary, status and period dates", () => {
  const html = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary }));
  assert.match(html, /Professional/u); assert.match(html, />Active</u); assert.match(html, /Monthly billing/u);
  assert.match(html, /Feb 1, 2026/u); assert.match(html, /Mar 1, 2026/u); assert.match(html, /1[\s\S]*?of 2/u); assert.match(html, /No automatic charge is scheduled/u);
});

test("renewal overview uses the canonical billing period and keeps cancellation and downgrade controls distinct", () => {
  const yearly: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, billingModel: "annual", billingPeriod: "yearly" } };
  const grace: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, status: "grace" } };
  const expired: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, status: "expired" } };
  const controls: CustomerSubscriptionSummary = { ...yearly, subscription: { ...yearly.subscription!, cancellationScheduled: true, cancellationEffectiveAt: "2026-03-01T00:00:00.000Z", scheduledDowngradePlanKey: "free", scheduledDowngradeAt: "2026-03-01T00:00:00.000Z" } };
  const yearlyHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: yearly }));
  const graceHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: grace }));
  const expiredHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: expired }));
  const controlsHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: controls }));
  assert.match(yearlyHtml, /Your yearly subscription is active through the expiry date shown below/u); assert.match(yearlyHtml, /administrator approval extends the subscription/u); assert.match(yearlyHtml, /No automatic charge/u);
  assert.match(graceHtml, /seven-day grace period/u); assert.match(graceHtml, /Public websites stay online/u); assert.match(graceHtml, /editing and publishing are paused/u); assert.match(graceHtml, /pending payment does not extend access/u);
  assert.match(expiredHtml, /seven-day grace period have ended/u); assert.match(expiredHtml, /Public websites are suspended/u); assert.match(expiredHtml, /data is retained/u);
  assert.match(controlsHtml, /Cancellation is scheduled/u); assert.match(controlsHtml, /Downgrade scheduled/u);
});

test("overview shows grace, expired subscription and expired trial context from the summary", () => {
  const grace: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, status: "grace" } };
  const expired: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, status: "expired" } };
  const trial: CustomerSubscriptionSummary = { ...summary, currentPlan: { ...summary.currentPlan, planKey: "free", planName: "Essential", planType: "free" }, subscription: null, trial: { state: "expired", startedAt: "2025-01-01T00:00:00.000Z", expiresAt: "2025-02-01T00:00:00.000Z", endedAt: "2025-02-01T00:00:00.000Z", durationDays: 30, planKey: "basic", configurationVersionId: id } };
  const graceHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: grace }));
  const expiredHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: expired }));
  const trialHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: trial }));
  assert.match(graceHtml, /Grace period/u); assert.match(graceHtml, /seven-day grace period/u);
  assert.match(expiredHtml, />Expired</u); assert.match(expiredHtml, /Public websites are suspended/u);
  assert.match(trialHtml, /Trial ended/u); assert.match(trialHtml, /no seven-day grace period/u); assert.match(trialHtml, /submit payment for administrator review/u);
});

test("paid lifecycle messaging shows expiry, exact grace end, renewal rules and post-grace retention", () => {
  const grace: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, status: "grace" } };
  const expired: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, status: "expired" } };
  const activeHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary }));
  const graceHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: grace }));
  const expiredHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: expired }));
  assert.match(activeHtml, /Current period/u); assert.match(activeHtml, /Mar 1, 2026/u); assert.match(activeHtml, /administrator approval extends the subscription/u);
  assert.match(graceHtml, /ending Mar 8, 2026/u); assert.match(graceHtml, /approval during grace extends from the original expiry/u);
  assert.match(expiredHtml, /websites suspended by an administrator/u); assert.match(expiredHtml, /subject to account and site restrictions/u);
});

test("trial messaging distinguishes active and expired trials from paid grace", () => {
  const trialBase: CustomerSubscriptionSummary = { ...summary, currentPlan: { ...summary.currentPlan, planKey: "free", planName: "Essential", planType: "free" }, subscription: null, trial: { state: "active", startedAt: "2026-02-01T00:00:00.000Z", expiresAt: "2026-03-01T00:00:00.000Z", endedAt: null, durationDays: 28, planKey: "basic", configurationVersionId: id } };
  const activeHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: trialBase }));
  const expiredHtml = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: { ...trialBase, trial: { ...trialBase.trial, state: "expired", endedAt: "2026-03-01T00:00:00.000Z" } } }));
  assert.match(activeHtml, /Trial period/u); assert.match(activeHtml, /Feb 1, 2026[\s\S]*?Mar 1, 2026/u); assert.match(activeHtml, /no seven-day grace period after trial expiry/u); assert.match(activeHtml, /approved payment can replace the trial/u);
  assert.match(expiredHtml, /Trial ended/u); assert.match(expiredHtml, /no seven-day grace period/u); assert.match(expiredHtml, /paid access/u); assert.doesNotMatch(expiredHtml, /seven-day grace period after trial expiry/u);
});

test("cancellation and scheduled downgrade remain visible with lifecycle messaging", () => {
  const scheduled: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, cancellationScheduled: true, cancellationEffectiveAt: "2026-03-01T00:00:00.000Z", scheduledDowngradePlanKey: "free", scheduledDowngradeAt: "2026-03-01T00:00:00.000Z" } };
  const html = renderToStaticMarkup(createElement(CustomerSubscriptionOverview, { summary: scheduled, controls: { information, onBeginCancellation: () => undefined, onConfirmCancellation: () => undefined, onDismissCancellation: () => undefined, onReactivate: () => undefined, onChooseDowngrade: () => undefined, onConfirmDowngrade: () => undefined, onDismissDowngrade: () => undefined, onBeginDowngradeCancellation: () => undefined, onConfirmDowngradeCancellation: () => undefined, onDismissDowngradeCancellation: () => undefined } }));
  assert.match(html, /Cancellation is scheduled/u); assert.match(html, /Downgrade scheduled/u); assert.match(html, /Reactivate subscription/u); assert.match(html, /Cancel scheduled downgrade/u);
});

test("billing preference control separates current cadence from next renewal and shows catalog prices", () => {
  const props = { summary, information, onChooseRenewalPeriod: (_period: "monthly" | "yearly") => undefined, onConfirmRenewalPeriod: () => undefined, onDismissRenewalPeriod: () => undefined };
  const html = renderToStaticMarkup(createElement(SubscriptionLifecycleControls, props));
  const selectedYearly: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, renewalBillingPeriod: "yearly" } };
  const yearlyHtml = renderToStaticMarkup(createElement(SubscriptionLifecycleControls, { ...props, summary: selectedYearly }));
  assert.deepEqual(availableRenewalBillingPeriods(summary, information), ["monthly", "yearly"]);
  assert.equal(selectedRenewalBillingPeriod(summary), "monthly");
  assert.match(html, /Current period: Monthly/u); assert.match(html, /Next-renewal billing preference/u); assert.match(html, /Yearly/u); assert.match(html, /1,000\.00/u); assert.match(html, /\/ year/u);
  assert.match(html, /expiry, current plan benefits, cancellation, or scheduled downgrade/u);
  assert.match(yearlyHtml, /Selected for next renewal/u); assert.match(yearlyHtml, /Current period: Monthly/u); assert.doesNotMatch(yearlyHtml, /Choose yearly for next renewal/u);
});

test("billing preference confirmation states existing dates and benefits remain unchanged", () => {
  const html = renderToStaticMarkup(createElement(SubscriptionLifecycleControls, { summary, information, confirmingBillingPeriodChange: true, selectedRenewalPeriod: "yearly", onChooseRenewalPeriod: () => undefined, onConfirmRenewalPeriod: () => undefined, onDismissRenewalPeriod: () => undefined }));
  assert.match(html, /Confirm yearly billing for your next renewal/u); assert.match(html, /preference changes now/u); assert.match(html, /current expiry date and benefits stay the same/u); assert.match(html, /scheduled cancellation or downgrade remains unchanged/u); assert.match(html, /Confirm yearly/u); assert.match(html, /Keep current preference/u);
});

test("billing preference choices follow active finite subscription and available catalog prices", () => {
  assert.deepEqual(availableRenewalBillingPeriods({ ...summary, subscription: { ...summary.subscription!, status: "grace" } }, information), []);
  assert.deepEqual(availableRenewalBillingPeriods({ ...summary, subscription: { ...summary.subscription!, expiresAt: null } }, information), []);
  assert.deepEqual(availableRenewalBillingPeriods({ ...summary, currentPlan: { ...summary.currentPlan, planKey: "premium" } }, information), []);
  const noYearly: PublicPlanInformation = { ...information, pricing: information.pricing?.filter((price) => !(price.planKey === "basic" && price.billingPeriod === "annual")) ?? null };
  assert.deepEqual(availableRenewalBillingPeriods(summary, noYearly), ["monthly"]);
  assert.deepEqual(availableRenewalBillingPeriods(summary, { ...information, pricing: null }), []);
});

test("monthly and yearly preference changes update then refresh; selecting the current preference is a no-op", async () => {
  const calls: string[] = [];
  const operations = { update: async (period: "monthly" | "yearly") => { calls.push("update:" + period); }, refresh: async () => { calls.push("refresh"); } };
  assert.equal(await runRenewalBillingPeriodAction("yearly", "monthly", operations), true);
  assert.deepEqual(calls, ["update:yearly", "refresh"]);
  calls.length = 0;
  assert.equal(await runRenewalBillingPeriodAction("monthly", "yearly", operations), true);
  assert.deepEqual(calls, ["update:monthly", "refresh"]);
  calls.length = 0;
  assert.equal(await runRenewalBillingPeriodAction("monthly", "monthly", operations), false);
  assert.deepEqual(calls, []);
  let unexpectedRefresh = false;
  await assert.rejects(runRenewalBillingPeriodAction("yearly", "monthly", { update: async () => { throw new Error("Billing period unavailable"); }, refresh: async () => { unexpectedRefresh = true; } }), /Billing period unavailable/u);
  assert.equal(unexpectedRefresh, false);
  assert.deepEqual(calls, []);
  const lock = { current: false }; let release!: () => void; let updates = 0;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = runSingleFlightAction(lock, async () => { await runRenewalBillingPeriodAction("yearly", "monthly", { update: async () => { updates += 1; await gate; }, refresh: async () => undefined }); });
  assert.equal(await runSingleFlightAction(lock, async () => { updates += 1; }), false);
  release(); assert.equal(await first, true); assert.equal(updates, 1);
});

test("billing preference controls remain independent when cancellation and downgrade are scheduled", () => {
  const scheduled: CustomerSubscriptionSummary = { ...summary, subscription: { ...summary.subscription!, cancellationScheduled: true, cancellationEffectiveAt: "2026-03-01T00:00:00.000Z", scheduledDowngradePlanKey: "free", scheduledDowngradeAt: "2026-03-01T00:00:00.000Z" } };
  const html = renderToStaticMarkup(createElement(SubscriptionLifecycleControls, { summary: scheduled, information, confirmingBillingPeriodChange: true, selectedRenewalPeriod: "yearly", onChooseRenewalPeriod: () => undefined, onConfirmRenewalPeriod: () => undefined, onDismissRenewalPeriod: () => undefined, onReactivate: () => undefined, onBeginDowngradeCancellation: () => undefined, onConfirmDowngradeCancellation: () => undefined, onDismissDowngradeCancellation: () => undefined }));
  assert.match(html, /Confirm yearly billing/u); assert.match(html, /Keep renewal enabled/u); assert.match(html, /scheduled downgrade will remain in place/u); assert.match(html, /Cancel scheduled downgrade/u);
});

test("eligible paid subscriptions show cancellation details and require a separate confirmation action",()=>{
  assert.equal(canCancelSubscription(summary),true);
  const props={summary,onBeginCancellation:()=>undefined,onConfirmCancellation:()=>undefined,onDismissCancellation:()=>undefined};
  const initial=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,props));
  const confirming=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,{...props,confirmingCancellation:true}));
  assert.match(initial,/Cancel future renewal/u); assert.match(initial,/through Mar 1, 2026/u); assert.match(initial,/seven-day grace period/u); assert.match(initial,/does not refund/u);
  assert.doesNotMatch(initial,/Confirm cancellation/u); assert.match(confirming,/Confirm cancellation/u); assert.match(confirming,/Keep subscription/u);
});

test("scheduled cancellation offers reactivation and states that a scheduled downgrade remains",()=>{
  const scheduled:CustomerSubscriptionSummary={...summary,subscription:{...summary.subscription!,cancellationScheduled:true,cancellationEffectiveAt:"2026-03-01T00:00:00.000Z",scheduledDowngradePlanKey:"free",scheduledDowngradeAt:"2026-03-01T00:00:00.000Z"}};
  assert.equal(canReactivateSubscription(scheduled),true); assert.equal(canCancelSubscription(scheduled),false);
  const html=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,{summary:scheduled,onReactivate:()=>undefined}));
  assert.match(html,/Reactivate subscription/u); assert.match(html,/monthly billing preference/u); assert.match(html,/scheduled downgrade will remain in place/u);
});

test("grace, expired, unpaid and non-finite subscriptions do not expose cancellation or reactivation controls",()=>{
  const ineligible=[
    {...summary,subscription:{...summary.subscription!,status:"grace" as const}},
    {...summary,subscription:{...summary.subscription!,status:"expired" as const,cancellationScheduled:true}},
    {...summary,currentPlan:{...summary.currentPlan,planKey:"free" as const},subscription:{...summary.subscription!,cancellationScheduled:false}},
    {...summary,subscription:{...summary.subscription!,expiresAt:null}},
    {...summary,subscription:null},
  ] as CustomerSubscriptionSummary[];
  for(const candidate of ineligible){
    assert.equal(canCancelSubscription(candidate),false); assert.equal(canReactivateSubscription(candidate),false);
    assert.equal(renderToStaticMarkup(createElement(SubscriptionLifecycleControls,{summary:candidate,onBeginCancellation:()=>undefined,onConfirmCancellation:()=>undefined,onDismissCancellation:()=>undefined,onReactivate:()=>undefined})),"");
  }
});

test("lifecycle action calls the existing endpoint before refreshing the canonical summary",async()=>{
  const calls:string[]=[];
  await runSubscriptionLifecycleAction("cancel",{cancel:async()=>{calls.push("cancel");},reactivate:async()=>{calls.push("reactivate");},refresh:async()=>{calls.push("refresh");}});
  assert.deepEqual(calls,["cancel","refresh"]);
  calls.length=0;
  await runSubscriptionLifecycleAction("reactivate",{cancel:async()=>{calls.push("cancel");},reactivate:async()=>{calls.push("reactivate");},refresh:async()=>{calls.push("refresh");}});
  assert.deepEqual(calls,["reactivate","refresh"]);
});

test("failed lifecycle actions do not refresh and rapid duplicate submissions run once",async()=>{
  let refreshes=0;
  await assert.rejects(runSubscriptionLifecycleAction("cancel",{cancel:async()=>{throw new Error("Cancellation unavailable");},reactivate:async()=>undefined,refresh:async()=>{refreshes+=1;}}),/Cancellation unavailable/u);
  assert.equal(refreshes,0);
  const lock={current:false}; let release!:()=>void; let calls=0;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const first=runSingleFlightAction(lock,async()=>{calls+=1;await gate;});
  const second=await runSingleFlightAction(lock,async()=>{calls+=1;});
  assert.equal(second,false); assert.equal(calls,1); release(); assert.equal(await first,true);
});

test("downgrade choices include only active lower public plans with the required price",()=>{
  assert.deepEqual(eligibleDowngradePlanKeys(information,"basic"),["free"]);
  assert.deepEqual(eligibleDowngradePlanKeys(information,"premium"),["free","basic"]);
  const unavailable:PublicPlanInformation={...information,plans:information.plans.map(plan=>({...plan,isActive:plan.planKey==="premium"?true:false})),pricing:null};
  assert.deepEqual(eligibleDowngradePlanKeys(unavailable,"premium"),[]);
  const noBasicPrice:PublicPlanInformation={...information,pricing:information.pricing?.filter(price=>price.planKey!=="basic")??null};
  assert.deepEqual(eligibleDowngradePlanKeys(noBasicPrice,"premium"),["free"]);
});

test("downgrade eligibility requires an active finite period and no existing schedule, but is independent of cancellation",()=>{
  const choices=["free"] as const;
  assert.equal(canScheduleDowngrade(summary,choices),true);
  const withCancellation:CustomerSubscriptionSummary={...summary,subscription:{...summary.subscription!,cancellationScheduled:true}};
  assert.equal(canScheduleDowngrade(withCancellation,choices),true);
  assert.equal(canScheduleDowngrade({...summary,subscription:{...summary.subscription!,status:"grace"}},choices),false);
  assert.equal(canScheduleDowngrade({...summary,subscription:{...summary.subscription!,expiresAt:null}},choices),false);
  assert.equal(canScheduleDowngrade({...summary,subscription:{...summary.subscription!,scheduledDowngradePlanKey:"free"}},choices),false);
  assert.equal(canScheduleDowngrade(summary,[]),false);
});

test("scheduled downgrade shows its target, effective date, retained benefits and confirmation",()=>{
  const props={summary,information,onChooseDowngrade:()=>undefined,onConfirmDowngrade:()=>undefined,onDismissDowngrade:()=>undefined};
  const initial=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,props));
  const confirming=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,{...props,confirmingDowngrade:true,selectedDowngradePlanKey:"free"}));
  assert.match(initial,/Choose Essential/u); assert.match(initial,/end of your current subscription period on Mar 1, 2026/u);
  assert.match(initial,/current plan and benefits remain/u); assert.doesNotMatch(initial,/Confirm downgrade/u);
  assert.match(confirming,/Confirm downgrade to Essential/u); assert.match(confirming,/on Mar 1, 2026/u);
});

test("existing scheduled downgrade displays current and target plans and offers a confirmed cancellation",()=>{
  const scheduled:CustomerSubscriptionSummary={...summary,subscription:{...summary.subscription!,cancellationScheduled:true,scheduledDowngradePlanKey:"free",scheduledDowngradeAt:"2026-03-01T00:00:00.000Z"}};
  assert.equal(canCancelScheduledDowngrade(scheduled),true);
  const props={summary:scheduled,onBeginDowngradeCancellation:()=>undefined,onConfirmDowngradeCancellation:()=>undefined,onDismissDowngradeCancellation:()=>undefined};
  const initial=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,props));
  const confirming=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,{...props,confirmingDowngradeCancellation:true}));
  const overview=renderToStaticMarkup(createElement(CustomerSubscriptionOverview,{summary:scheduled}));
  assert.match(overview,/Professional to Essential on Mar 1, 2026/u); assert.match(overview,/benefits remain until that date/u);
  assert.match(initial,/Cancel scheduled downgrade/u); assert.match(initial,/does not reactivate renewal/u);
  assert.match(confirming,/Confirm cancelling the downgrade/u); assert.match(confirming,/Keep scheduled change/u);
  assert.equal(canCancelScheduledDowngrade({...scheduled,subscription:{...scheduled.subscription!,status:"grace"}}),false);
});

test("an applied downgrade is shown as applied and no longer exposes pending controls",()=>{
  const applied:CustomerSubscriptionSummary={...summary,subscription:{...summary.subscription!,scheduledDowngradePlanKey:"free",scheduledDowngradeAt:"2026-03-01T00:00:00.000Z",scheduledDowngradeAppliedAt:"2026-03-01T00:00:00.000Z"}};
  assert.equal(hasPendingScheduledDowngrade(applied),false);
  assert.equal(canCancelScheduledDowngrade(applied),false);
  assert.equal(canScheduleDowngrade(applied,["free"]),true);
  const overview=renderToStaticMarkup(createElement(CustomerSubscriptionOverview,{summary:applied}));
  const controls=renderToStaticMarkup(createElement(SubscriptionLifecycleControls,{summary:applied,information,onBeginDowngradeCancellation:()=>undefined,onConfirmDowngradeCancellation:()=>undefined,onDismissDowngradeCancellation:()=>undefined}));
  assert.match(overview,/Downgrade applied/u);
  assert.doesNotMatch(controls,/Cancel scheduled downgrade/u);
});

test("schedule and cancel actions call only their matching endpoint then refresh the summary",async()=>{
  const calls:string[]=[];
  const operations={schedule:async(planKey:"free"|"basic")=>{calls.push(`schedule:${planKey}`);},cancel:async()=>{calls.push("cancel-downgrade");},refresh:async()=>{calls.push("refresh");}};
  await runScheduledDowngradeAction("schedule",operations,"free");
  assert.deepEqual(calls,["schedule:free","refresh"]);
  calls.length=0;
  await runScheduledDowngradeAction("cancel",operations);
  assert.deepEqual(calls,["cancel-downgrade","refresh"]);
});

test("downgrade API errors do not refresh and duplicate actions remain single-flight",async()=>{
  let refreshes=0;
  await assert.rejects(runScheduledDowngradeAction("schedule",{schedule:async()=>{throw new Error("Downgrade target unavailable");},cancel:async()=>undefined,refresh:async()=>{refreshes+=1;}},"basic"),/Downgrade target unavailable/u);
  assert.equal(refreshes,0);
  const lock={current:false}; let calls=0; let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const first=runSingleFlightAction(lock,async()=>{calls+=1;await gate;});
  assert.equal(await runSingleFlightAction(lock,async()=>{calls+=1;}),false);
  assert.equal(calls,1); release(); assert.equal(await first,true);
});

test("monthly and yearly selection filters catalog prices by their configured periods", () => {
  assert.deepEqual(pricesForBillingPeriod(information, "basic", "monthly").map((price) => price.billingPeriod), ["monthly"]);
  assert.deepEqual(pricesForBillingPeriod(information, "basic", "yearly").map((price) => price.billingPeriod), ["annual"]);
  assert.match(comparison("monthly"), /ETB\s?85\.00/u);
  assert.match(comparison("yearly"), /ETB\s?1,000\.00/u);
  assert.match(comparison("monthly"), /Request monthly renewal/u);
  assert.match(comparison("yearly"), /Request yearly renewal/u);
});

test("active promotion shows base price, discount, final amount, name and end date", () => {
  const html = comparison();
  assert.match(html, /100\.00/u); assert.match(html, /Launch offer/u); assert.match(html, /15% off/u); assert.match(html, /save ETB\s?15\.00/u); assert.match(html, /85\.00/u); assert.match(html, /Mar 1, 2026/u);
});

test("scheduled promotion is visible without reducing the selected price", () => {
  const html = comparison("yearly");
  assert.match(html, /Upcoming: Spring offer/u); assert.match(html, /20% off from Dec 1, 2026/u); assert.match(html, /current price remains ETB\s?1,000\.00/u); assert.doesNotMatch(html, /ETB\s?800\.00/u);
});

test("Business Plus is presented as manually priced and has no recurring price label", () => {
  const html = comparison("yearly");
  assert.match(html, /Business Plus/u); assert.match(html, /ETB\s?5,000\.00/u); assert.match(html, /Pricing is arranged manually/u); assert.doesNotMatch(html, /ETB\s?5,000\.00[^<]*\/ year/u);
});

test("comparison explains feature availability and unlimited limits", () => {
  const html = comparison();
  assert.match(html, /Custom pages/u); assert.match(html, /Create additional public pages/u); assert.match(html, /Included/u); assert.match(html, /Not included/u); assert.match(html, /Unlimited/u);
});

test("request and cancellation actions remain available", () => {
  const request: PlanChangeRequest = { id, currentPlanKey: "free", requestedPlanKey: "basic", requestType: "plan_change", status: "awaiting_payment", message: null, createdAt: "2026-02-01T00:00:00.000Z", decidedAt: null, decisionReason: null, cancelledAt: null, closedAt: null, closeReason: null };
  const comparisonHtml = renderToStaticMarkup(createElement(PlanComparison, { information, currentPlanKey: "free", period: "monthly", onPeriodChange: () => undefined, activeRequest: false, busy: false, onChangePlan: () => undefined }));
  const historyHtml = renderToStaticMarkup(createElement(PlanChangeRequestHistory, { requests: [request], onCancel: () => undefined }));
  assert.match(comparisonHtml, /Request Professional/u); assert.match(comparisonHtml, /Request monthly renewal/u); assert.match(historyHtml, /Cancel request/u); assert.match(historyHtml, /Payment needed/u);
});

test("payment history keeps payment status and receipt access available", () => {
  const payment: PaymentRequest = { id, planChangeRequestId: "00000000-0000-4000-8000-000000000003", planKey: "basic", priceId: "00000000-0000-4000-8000-000000000004", billingPeriod: "monthly", amount: 85, currency: "ETB", method: "cbe", transactionReference: "TXN-1234", receiptId: "00000000-0000-4000-8000-000000000005", status: "pending", submittedAt: "2026-02-01T00:00:00.000Z", reviewedBy: null, reviewedAt: null, rejectionReason: null };
  const html = renderToStaticMarkup(createElement(PaymentHistory, { payments: [payment] }));
  assert.match(html, /Payment requests/u); assert.match(html, /Pending verification/u); assert.match(html, /View receipt/u); assert.match(html, /TXN-1234/u);
});

test("pending renewal history explains current-period and grace behavior without claiming automatic payment", () => {
  const payment: PaymentRequest = { id, planChangeRequestId: "00000000-0000-4000-8000-000000000003", planKey: "basic", priceId: "00000000-0000-4000-8000-000000000004", billingPeriod: "annual", amount: 250, currency: "ETB", method: "cbe", transactionReference: "TXN-RENEWAL", receiptId: "00000000-0000-4000-8000-000000000005", status: "pending", submittedAt: "2026-02-01T00:00:00.000Z", reviewedBy: null, reviewedAt: null, rejectionReason: null };
  const renewalRequest: PlanChangeRequest = { id: payment.planChangeRequestId, currentPlanKey: "basic", requestedPlanKey: "basic", requestType: "renewal", status: "awaiting_payment", message: null, createdAt: payment.submittedAt, decidedAt: null, decisionReason: null, cancelledAt: null, closedAt: null, closeReason: null };
  const html = renderToStaticMarkup(createElement(PaymentHistory, { payments: [payment], requests: [renewalRequest], subscription: { ...summary.subscription!, status: "active", billingPeriod: "monthly", expiresAt: "2026-03-01T00:00:00.000Z" } }));
  assert.match(html, /Yearly billing/u); assert.match(html, /yearly renewal is awaiting administrator review/u); assert.match(html, /current period still ends Mar 1, 2026/u); assert.match(html, /pending payment does not extend it/u); assert.match(html, /no automatic charge/u);
});

test("approved payment shows its linked period while unlinked payments have no guessed period", () => {
  const approved: PaymentRequest = { id, planChangeRequestId: "00000000-0000-4000-8000-000000000003", planKey: "basic", priceId: "00000000-0000-4000-8000-000000000004", billingPeriod: "annual", amount: 250, currency: "ETB", method: "telebirr", transactionReference: "TXN-APPROVED", receiptId: "00000000-0000-4000-8000-000000000005", status: "approved", submittedAt: "2026-02-01T00:00:00.000Z", reviewedBy: id, reviewedAt: "2026-02-02T00:00:00.000Z", rejectionReason: null, subscriptionPeriod: { startedAt: "2026-02-02T00:00:00.000Z", endsAt: "2027-02-02T00:00:00.000Z", planKey: "basic", billingPeriod: "annual" } };
  const rejected: PaymentRequest = { ...approved, id: "00000000-0000-4000-8000-000000000009", status: "rejected", rejectionReason: "Receipt was unreadable", subscriptionPeriod: null };
  const renewalRequest: PlanChangeRequest = { id: approved.planChangeRequestId, currentPlanKey: "basic", requestedPlanKey: "basic", requestType: "renewal", status: "approved", message: null, createdAt: approved.submittedAt, decidedAt: approved.reviewedAt, decisionReason: "Payment confirmed", cancelledAt: null, closedAt: null, closeReason: null };
  const html = renderToStaticMarkup(createElement(PaymentHistory, { payments: [approved, rejected], requests: [renewalRequest] }));
  assert.match(html, /Subscription period created by this payment/u); assert.match(html, /Feb 2, 2026[\s\S]*?Feb 2, 2027/u); assert.match(html, /Professional.*Yearly billing/u); assert.match(html, /approved your yearly renewal/u); assert.match(html, /confirmed start and end dates/u);
  assert.match(html, /Receipt was unreadable/u); assert.equal((html.match(/Subscription period created by this payment/gu) ?? []).length, 1);
});

test("loading and error states provide accessible feedback and retry", () => {
  const loading = renderToStaticMarkup(createElement(CustomerSubscriptionLoadState, { loading: true, onRetry: () => undefined }));
  const error = renderToStaticMarkup(createElement(CustomerSubscriptionLoadState, { loading: false, error: "Catalog unavailable", onRetry: () => undefined }));
  assert.match(loading, /role="status"/u); assert.match(loading, /Loading Plans &amp; Billing/u); assert.match(error, /role="alert"/u); assert.match(error, /Catalog unavailable/u); assert.match(error, /Try again/u);
});

test("comparison layout includes narrow-screen stacking and responsive plan columns", () => {
  const html = comparison();
  assert.match(html, /grid items-stretch gap-4 lg:grid-cols-3/u); assert.match(html, /flex flex-col gap-4 sm:flex-row/u); assert.match(html, /Choose a billing period/u);
});

test("subscription history renders completed, scheduled, cancelled, plan, period and trial details as supplied", () => {
  const events: HistoryEvent[] = [
    historyEvent({ id: "00000000-0000-4000-8000-000000000011", eventType: "trial_regranted", status: "completed", occurredAt: "2026-03-03T12:00:00.000Z", description: "Trial access was granted again", trial: { action: "regranted", startedAt: "2026-03-03T12:00:00.000Z", expiresAt: "2026-03-10T12:00:00.000Z", endedAt: null, durationSeconds: 604800, planKey: "free", planName: "Essential", configurationVersionId: id } }),
    historyEvent({ id: "00000000-0000-4000-8000-000000000012", eventType: "downgrade_scheduled", status: "scheduled", occurredAt: "2026-03-02T12:00:00.000Z", effectiveAt: "2026-04-01T00:00:00.000Z", description: "A downgrade was scheduled", planKey: "free", planName: "Essential", billingPeriod: "monthly", detail: "Your current plan remains until the effective date." }),
    historyEvent({ id: "00000000-0000-4000-8000-000000000013", eventType: "period_recorded", status: "completed", source: "subscription_period", occurredAt: "2026-03-01T12:00:00.000Z", description: "A subscription period was recorded", subscriptionPeriod: { id, planKey: "basic", planName: "Professional", billingPeriod: "annual", startedAt: "2026-03-01T12:00:00.000Z", endsAt: "2027-03-01T12:00:00.000Z", purchasedAt: "2026-03-01T12:00:00.000Z", sourceKind: "payment", priceSnapshot: { amount: 1200, currency: "ETB", billingPeriod: "annual" } } }),
    historyEvent({ id: "00000000-0000-4000-8000-000000000014", eventType: "downgrade_cancelled", status: "cancelled", occurredAt: "2026-02-28T12:00:00.000Z", description: "The scheduled downgrade was cancelled", previousPlanKey: "premium", newPlanKey: "basic" }),
  ];
  const html = renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events }));
  assert.ok(html.indexOf("Trial access was granted again") < html.indexOf("A downgrade was scheduled"));
  assert.ok(html.indexOf("A downgrade was scheduled") < html.indexOf("A subscription period was recorded"));
  assert.match(html, /Completed/u); assert.match(html, /Scheduled/u); assert.match(html, /Cancelled/u);
  assert.match(html, /Period plan: Professional/u); assert.match(html, /Billing period: Yearly/u); assert.match(html, /ETB\s?1,200\.00/u);
  assert.match(html, /Effective date/u); assert.match(html, /Essential/u); assert.match(html, /Mar 3, 2026/u);
  assert.match(html, /Trial period/u); assert.match(html, /current plan remains until the effective date/u);
  assert.doesNotMatch(html, /configurationVersionId|00000000-0000-4000-8000/u);
});

test("subscription history handles missing details, empty, loading, error and bounded pagination states", () => {
  const event = historyEvent({ id, eventType: "activated", status: "completed", occurredAt: "2026-01-01T00:00:00.000Z", description: "Subscription started" });
  const missing = renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events: [event] }));
  assert.match(missing, /Subscription started/u); assert.doesNotMatch(missing, /undefined|null|Recorded price/u);
  const empty = renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events: [] }));
  assert.match(empty, /No subscription history yet/u); assert.match(empty, /Payment requests are listed separately/u);
  const loading = renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events: [], loading: true }));
  assert.match(loading, /Loading subscription history/u);
  const error = renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events: [], error: "History service unavailable", onRetry: () => undefined }));
  assert.match(error, /History service unavailable/u); assert.match(error, /Try again/u);
  const page = renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events: [event], hasNext: true, onLoadMore: () => undefined }));
  assert.match(page, /Load older history/u); assert.match(page, /Subscription events, newest first/u);
  assert.doesNotMatch(renderToStaticMarkup(createElement(CustomerSubscriptionHistoryTimeline, { events: [event], hasNext: false })), /Load older history/u);
});
