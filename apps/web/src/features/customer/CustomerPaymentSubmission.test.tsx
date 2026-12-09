import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanChangeRequest, CustomerPaymentPriceSchema, PaymentAccountSchema } from "@habesha/contracts";
import type { z } from "zod";
import { CustomerPaymentSubmission } from "./CustomerPaymentSubmission.js";

const id="00000000-0000-4000-8000-000000000001";
const request:PlanChangeRequest={id,currentPlanKey:"free",requestedPlanKey:"basic",requestType:"plan_change",status:"awaiting_payment",message:null,createdAt:"2026-11-24T00:00:00.000Z",decidedAt:null,decisionReason:null,cancelledAt:null,closedAt:null,closeReason:null};
const method:z.infer<typeof PaymentAccountSchema>={method:"cbe",accountHolder:"Habesha Sites",accountNumber:"1234567890",phoneNumber:null,instructions:"Pay to the listed account.",isActive:true,updatedAt:null};

test("payment checkout shows original amount, discount and payable amount",()=>{
  const price:z.infer<typeof CustomerPaymentPriceSchema>={id,planKey:"basic",currency:"ETB",billingPeriod:"monthly",amount:100,promotion:{id,name:"Launch offer",percentage:15,discountAmount:15,finalAmount:85,startsAt:"2026-11-01T00:00:00.000Z",endsAt:"2026-12-01T00:00:00.000Z"}};
  const html=renderToStaticMarkup(createElement(CustomerPaymentSubmission,{request,prices:[price],methods:[method],onSubmitted:async()=>undefined}));
  assert.match(html,/Launch offer|15% off/u);assert.match(html,/85\.00/u);assert.match(html,/per month/u);
});

test("zero-payable full discounts are blocked from manual payment submission",()=>{
  const price:z.infer<typeof CustomerPaymentPriceSchema>={id,planKey:"basic",currency:"ETB",billingPeriod:"annual",amount:100,promotion:{id,name:"Full offer",percentage:100,discountAmount:100,finalAmount:0,startsAt:"2026-11-01T00:00:00.000Z",endsAt:"2026-12-01T00:00:00.000Z"}};
  const html=renderToStaticMarkup(createElement(CustomerPaymentSubmission,{request,prices:[price],methods:[method],onSubmitted:async()=>undefined}));
  assert.match(html,/zero payable amount/u);assert.match(html,/Submit payment for verification[^<]*<\/button>/u);
  assert.match(html,/disabled=""/u);
});

test("renewal payment form explains manual approval and lets the customer choose a yearly period",()=>{
  const renewal:PlanChangeRequest={...request,requestType:"renewal",currentPlanKey:"basic",requestedPlanKey:"basic"};
  const price:z.infer<typeof CustomerPaymentPriceSchema>={id,planKey:"basic",currency:"ETB",billingPeriod:"annual",amount:1200};
  const html=renderToStaticMarkup(createElement(CustomerPaymentSubmission,{request:renewal,prices:[price],methods:[method],preferredBillingPeriod:"annual",onSubmitted:async()=>undefined}));
  assert.match(html,/Selected billing period: Yearly/u); assert.match(html,/manual.*administrator approval/u); assert.match(html,/no automatic charge/u); assert.match(html,/1,200\.00.*per year/u); assert.match(html,/yearly/u);
});
