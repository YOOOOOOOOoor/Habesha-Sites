import assert from "node:assert/strict";
import test from "node:test";
import { escapeEmailHtml, renderBillingNotificationEmail } from "./notificationEmailTemplates.js";

test("billing email templates provide a branded subject, text fallback, and escaped mobile-safe HTML", () => {
  const rendered = renderBillingNotificationEmail({
    notification: { type: "payment_rejected", title: "Needs <attention>", message: "Please check & update.", targetPath: "/customer/subscription" },
    customerName: "Asha <script>alert(1)</script>", appOrigin: "https://sites.example.test",
  });
  assert.equal(rendered.subject, "Payment needs attention");
  assert.match(rendered.text, /Please check & update\./u);
  assert.match(rendered.text, /https:\/\/sites\.example\.test\/customer\/subscription/u);
  assert.match(rendered.html, /name="viewport"/u);
  assert.match(rendered.html, /Needs &lt;attention&gt;/u);
  assert.match(rendered.html, /Please check &amp; update\./u);
  assert.doesNotMatch(rendered.html, /<script>/u);
  assert.equal(escapeEmailHtml("&<>\"'"), "&amp;&lt;&gt;&quot;&#39;");
});

test("email templates restrict links to customer routes and normalize greeting names", () => {
  const rendered = renderBillingNotificationEmail({
    notification: { type: "subscription_renewed", title: "Renewed", message: "Your plan is active.", targetPath: "https://attacker.example" },
    customerName: "  Asha\n Bekele  ", appOrigin: "https://sites.example.test/path",
  });
  assert.match(rendered.text, /Hello Asha Bekele/u);
  assert.match(rendered.text, /https:\/\/sites\.example\.test\/customer\/dashboard/u);
  assert.doesNotMatch(rendered.html, /attacker\.example/u);
  const traversal = renderBillingNotificationEmail({
    notification: { type: "subscription_renewed", title: "Renewed", message: "Your plan is active.", targetPath: "/customer/../admin" },
    customerName: "Asha", appOrigin: "https://sites.example.test",
  });
  assert.match(traversal.text, /https:\/\/sites\.example\.test\/customer\/dashboard/u);
});

test("expiry reminder emails include the persisted expiry text and subscription link",()=>{
  for(const [type,subject] of [["subscription_expiring_7_days","Your subscription expires in 7 days"],["subscription_expiring_1_day","Your subscription expires tomorrow"]] as const){
    const rendered=renderBillingNotificationEmail({
      notification:{type,title:"Subscription expires soon",message:"Your subscription expires on December 10, 2026 UTC.",targetPath:"/customer/subscription"},
      customerName:"Asha",appOrigin:"https://sites.example.test",
    });
    assert.equal(rendered.subject,subject);
    assert.match(rendered.text,/December 10, 2026 UTC/u);
    assert.match(rendered.html,/December 10, 2026 UTC/u);
    assert.match(rendered.text,/https:\/\/sites\.example\.test\/customer\/subscription/u);
  }
});
