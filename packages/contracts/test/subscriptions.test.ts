import assert from "node:assert/strict";
import { test } from "node:test";
import { AdminCustomerTrialGrantInputSchema, AdminCustomerTrialGrantResponseSchema, AdminPaymentRequestSchema, AdminSubscriptionBillingPeriodInputSchema, AdminSubscriptionDowngradeInputSchema, CustomerPaymentPriceSchema, CustomerSubscriptionSummarySchema, PLAN_ENTITLEMENT_FEATURES, PaymentReceiptUploadSchema, PaymentRequestCreateSchema, PaymentReviewSchema, PaymentAccountUpdateSchema, PlanChangeRequestCreateSchema, PlanChangeRequestStatusSchema, PlanConfigurationUpdateSchema, RecurringPlanPricingUpdateSchema, PlanPromotionCreateSchema, PlanPriceInputSchema, PlanPricingAdminSchema, PublicPlanPriceSchema } from "../src/index.js";

test("administrative subscription control inputs expose only supported choices",()=>{
 assert.equal(AdminSubscriptionBillingPeriodInputSchema.safeParse({billingPeriod:"monthly"}).success,true);
 assert.equal(AdminSubscriptionBillingPeriodInputSchema.safeParse({billingPeriod:"yearly"}).success,true);
 assert.equal(AdminSubscriptionBillingPeriodInputSchema.safeParse({billingPeriod:"annual"}).success,false);
 assert.equal(AdminSubscriptionDowngradeInputSchema.safeParse({planKey:"free"}).success,true);
 assert.equal(AdminSubscriptionDowngradeInputSchema.safeParse({planKey:"premium"}).success,false);
});

test("admin trial grants require a configured plan and bounded integer duration",()=>{
 const id="00000000-0000-4000-8000-000000000001";
 for(const durationDays of [1,7,14,30,365])assert.equal(AdminCustomerTrialGrantInputSchema.safeParse({planKey:"basic",durationDays}).success,true);
 for(const durationDays of [0,1.5,366])assert.equal(AdminCustomerTrialGrantInputSchema.safeParse({planKey:"basic",durationDays}).success,false);
 assert.equal(AdminCustomerTrialGrantInputSchema.safeParse({planKey:"legacy_free",durationDays:7}).success,false);
 assert.equal(AdminCustomerTrialGrantResponseSchema.safeParse({customerId:id,trialState:"active",planKey:"premium",configurationVersionId:id,durationDays:14,startedAt:"2026-11-24T00:00:00.000Z",expiresAt:"2026-12-08T00:00:00.000Z"}).success,true);
});

test("admin plan prices accept supported billing periods while public prices preserve future periods",()=>{
 assert.equal(PlanPriceInputSchema.safeParse({planKey:"basic",currency:"ETB",billingPeriod:"monthly",amount:20,isActive:true,reason:"Configured after review"}).success,true);
 assert.equal(PlanPriceInputSchema.safeParse({planKey:"basic",currency:"ETB",billingPeriod:"quarter_12",amount:20,isActive:true,reason:"Configured after review"}).success,false);
 assert.equal(PlanPriceInputSchema.safeParse({planKey:"basic",currency:"ET",billingPeriod:"month",amount:20,isActive:true,reason:"ok"}).success,false);
 assert.equal(PublicPlanPriceSchema.safeParse({planKey:"premium",currency:"USD",billingPeriod:"biennial",amount:0}).success,true);
});
test("admin pricing response accepts visibility, assignments, and audited plan availability changes",()=>{
 const id="00000000-0000-4000-8000-000000000001";
 const result=PlanPricingAdminSchema.safeParse({
  plans:[{planKey:"free",displayName:"Essential",isActive:true,isPublic:true,assignmentCount:2},{planKey:"basic",displayName:"Professional",isActive:true,isPublic:true,assignmentCount:0},{planKey:"premium",displayName:"Business Plus",isActive:true,isPublic:true,assignmentCount:0}],
  prices:[],
  audit:[{id,adminUserId:id,action:"availability_updated",planKey:"basic",previousValue:{isActive:false},newValue:{isActive:true},reason:"Approved launch",occurredAt:"2026-01-01T00:00:00.000Z"}],
 });
 assert.equal(result.success,true);
});
test("commercial plan configuration accepts only ETB and a valid annual or manual term",()=>{
 const base={amount:100,currency:"ETB",billingPeriod:"annual",priceActive:true,planActive:true,isPublic:true,reason:"Price reviewed"};
 assert.equal(PlanConfigurationUpdateSchema.safeParse(base).success,true);
 assert.equal(PlanConfigurationUpdateSchema.safeParse({...base,currency:"USD"}).success,false);
 assert.equal(PlanConfigurationUpdateSchema.safeParse({...base,billingPeriod:"august"}).success,false);
 assert.equal(PlanConfigurationUpdateSchema.safeParse({...base,amount:0}).success,true);
});

test("fixed monthly premium pricing and promotions validate amounts and scheduled periods",()=>{
 const recurring={yearlyAmount:1200,monthlyAmount:120,priceActive:true,reason:"Rate card"};
 assert.equal(RecurringPlanPricingUpdateSchema.safeParse(recurring).success,true);
 assert.equal(RecurringPlanPricingUpdateSchema.safeParse({...recurring,yearlyAmount:0}).success,false);
 assert.equal(RecurringPlanPricingUpdateSchema.safeParse({...recurring,monthlyAmount:0}).success,false);
 assert.equal(RecurringPlanPricingUpdateSchema.safeParse({...recurring,monthlyAmount:0.001}).success,false);
 const promo={name:"Launch",planKey:"basic",billingPeriod:"both",percentage:100,startsAt:"2026-11-25T00:00:00.000Z",endsAt:"2026-12-25T00:00:00.000Z",reason:"Launch campaign"};
 assert.equal(PlanPromotionCreateSchema.safeParse(promo).success,true);
 assert.equal(PlanPromotionCreateSchema.safeParse({...promo,percentage:0}).success,false);
 assert.equal(PlanPromotionCreateSchema.safeParse({...promo,endsAt:promo.startsAt}).success,false);
});
test("customer plan change contracts cannot carry customer identity, payment, or assignment authority",()=>{
 assert.equal(PlanChangeRequestStatusSchema.safeParse("pending").success,false);
 assert.deepEqual(PlanChangeRequestCreateSchema.safeParse({requestedPlanKey:"premium",message:"Please review"}).success,true);
 assert.equal(PlanChangeRequestCreateSchema.safeParse({requestedPlanKey:"premium",customerId:"attacker",paid:true}).success,false);
});

test("subscription summary separates current-period billing from next-renewal preference",()=>{
 const summary={
  currentPlan:{planKey:"basic",planName:"Professional",planType:"paid_tier",assignedAt:"2026-01-01T00:00:00.000Z"},
  trial:{state:"none",startedAt:null,expiresAt:null,endedAt:null,durationDays:null,planKey:null,configurationVersionId:null},
  subscription:{status:"active",billingModel:"monthly",billingPeriod:"monthly",renewalBillingPeriod:"yearly",startedAt:"2026-01-01T00:00:00.000Z",expiresAt:"2026-02-01T00:00:00.000Z",cancellationScheduled:false,cancellationEffectiveAt:null,scheduledDowngradePlanKey:null,scheduledDowngradeAt:null},
  entitlements:{planKey:"basic",planName:"Professional",features:PLAN_ENTITLEMENT_FEATURES.map(feature=>({key:feature.key,value:feature.valueType==="boolean"?true:null,source:"plan",operational:true})),resolvedAt:"2026-01-01T00:00:00.000Z"},
  usage:{websites:0,perWebsite:[]},
 };
 assert.equal(CustomerSubscriptionSummarySchema.safeParse(summary).success,true);
 assert.equal(CustomerSubscriptionSummarySchema.safeParse({...summary,subscription:{...summary.subscription,scheduledBillingPeriod:"annual"}}).success,false);
 assert.equal(CustomerSubscriptionSummarySchema.safeParse({...summary,subscription:{...summary.subscription,renewalBillingPeriod:"quarterly"}}).success,false);
});

test("payment contracts reject malformed references, client supplied amounts, and reasonless rejection",()=>{
 const valid={planChangeRequestId:"00000000-0000-4000-8000-000000000001",priceId:"00000000-0000-4000-8000-000000000002",method:"cbe",transactionReference:"TRX-12345",receiptId:"00000000-0000-4000-8000-000000000003"};
 assert.equal(PaymentRequestCreateSchema.safeParse(valid).success,true);
 assert.equal(PaymentRequestCreateSchema.safeParse({...valid,transactionReference:"!"}).success,false);
 assert.equal(PaymentRequestCreateSchema.safeParse({...valid,amount:1,currency:"USD",customerId:"spoof"}).success,false);
 assert.equal(PaymentReviewSchema.safeParse({decision:"reject"}).success,false);
 assert.equal(PaymentAccountUpdateSchema.safeParse({method:"telebirr",accountHolder:"Example",accountNumber:null,phoneNumber:"+251900000000",instructions:"Pay using the configured number",isActive:true,reason:"Reviewed"}).success,true);
 assert.equal(CustomerPaymentPriceSchema.safeParse({id:valid.priceId,planKey:"basic",currency:"ETB",billingPeriod:"quarterly",amount:450}).success,true);
 assert.equal(PaymentReceiptUploadSchema.safeParse({receiptId:valid.receiptId,mediaType:"image/png",sizeBytes:1024}).success,true);
 assert.equal(PaymentReceiptUploadSchema.safeParse({receiptId:valid.receiptId,mediaType:"application/pdf",sizeBytes:1024}).success,false);
});

test("admin payment details identify renewal versus plan-change purpose", () => {
 const id="00000000-0000-4000-8000-000000000001";
 const payment={id,planChangeRequestId:id,planKey:"basic",priceId:id,billingPeriod:"monthly",amount:100,currency:"ETB",method:"cbe",transactionReference:"TRX-1234",receiptId:id,status:"pending",submittedAt:"2026-01-01T00:00:00.000Z",reviewedBy:null,reviewedAt:null,rejectionReason:null,customerId:id,customerName:"Customer",customerEmail:"customer@example.test",requestType:"renewal"};
 assert.equal(AdminPaymentRequestSchema.safeParse(payment).success,true);
 assert.equal(AdminPaymentRequestSchema.safeParse({...payment,websiteId:id,websiteName:"restaurant-site"}).success,true);
 assert.equal(AdminPaymentRequestSchema.safeParse({...payment,websiteId:null,websiteName:null}).success,true);
 assert.equal(AdminPaymentRequestSchema.safeParse({...payment,requestType:undefined}).success,false);
 assert.equal(AdminPaymentRequestSchema.safeParse({...payment,requestType:"other"}).success,false);
});
