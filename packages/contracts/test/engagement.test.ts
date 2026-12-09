import assert from "node:assert/strict";
import test from "node:test";
import { AnalyticsQuerySchema, AnalyticsReportSchema, CustomerReviewInputSchema, CustomerReviewSelectionInputSchema, CustomerReviewSnapshotSchema, PublicRatingSummariesSchema, PublicReviewInputSchema, ReviewModerationInputSchema, ReviewStatusSchema, SupportConversationCreateSchema, SupportListQuerySchema, SupportStatusCountsSchema, SupportStatusUpdateSchema } from "../src/index.js";

test("support contracts bound initial content and accept only registered categories",()=>{
 assert.equal(SupportConversationCreateSchema.safeParse({category:"website",subject:"Help with my website",body:"Please help."}).success,true);
 assert.equal(SupportConversationCreateSchema.safeParse({category:"invented",subject:"Help",body:"Text"}).success,false);
 assert.equal(SupportConversationCreateSchema.safeParse({category:"other",subject:"x",body:""}).success,false);
 assert.equal(SupportStatusUpdateSchema.safeParse({status:"closed"}).success,true);
 assert.equal(SupportStatusUpdateSchema.safeParse({status:"deleted"}).success,false);
 assert.equal(SupportListQuerySchema.parse({priority:"false"}).priority,false);
 assert.deepEqual(SupportStatusCountsSchema.parse({open:4,in_progress:3,waiting_for_customer:2,resolved:9}),{open:4,in_progress:3,waiting_for_customer:2,resolved:9});
 assert.equal(SupportStatusCountsSchema.safeParse({open:-1,in_progress:3,waiting_for_customer:2,resolved:9}).success,false);
});
test("customer analytics query and public review input accept only supported ranges and bounded values",()=>{
 assert.equal(AnalyticsQuerySchema.parse({}).range,"30d");
 assert.equal(AnalyticsQuerySchema.safeParse({range:"year"}).success,true);
 assert.equal(AnalyticsQuerySchema.safeParse({range:"all"}).success,true);
 assert.equal(AnalyticsReportSchema.safeParse({enabled:true,from:"2026-11-01",to:"2026-11-30",pageViews:1,estimatedUniqueVisitors:1,sessions:1,productMenuItemViews:0,averageViewsPerDay:1,traffic:[],weekdayTraffic:[],hourlyTraffic:[],topPages:[],topItems:[],sources:[],devices:[]}).success,true);
 assert.equal(PublicReviewInputSchema.safeParse({rating:6,body:"A long enough review body"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({displayName:" ",rating:5,body:"A long enough review body"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({displayName:"Guest",rating:1,body:"short"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({displayName:"A guest name beyond the allowed limit".repeat(3),rating:5,body:"A long enough review body"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",photoAssetId:"d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",productId:"d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b"}).success,true);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",productId:"not-a-product"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",menuCategoryId:"coffee",menuItemId:"buna"}).success,true);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",menuCategoryId:"coffee",menuItemId:""}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",menuCategoryId:"coffee"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",productId:"d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b",menuItemId:"buna"}).success,false);
 assert.equal(PublicReviewInputSchema.safeParse({rating:5,body:"A long enough review body",productId:"d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b",menuCategoryId:"coffee",menuItemId:"buna"}).success,false);
});
test("customer review management supports visibility changes but no review rejection workflow",()=>{
 assert.equal(ReviewModerationInputSchema.safeParse({status:"hidden"}).success,true);
 assert.equal(ReviewModerationInputSchema.safeParse({status:"approved"}).success,true);
 assert.equal(ReviewModerationInputSchema.safeParse({status:"rejected"}).success,false);
 assert.equal(ReviewStatusSchema.safeParse("pending").success,false);
});
test("customer review library and website selection contracts validate bounded private data",()=>{
 assert.equal(CustomerReviewInputSchema.safeParse({customerName:"A customer",rating:5,photoAssetId:null}).success,true);
 assert.equal(CustomerReviewInputSchema.safeParse({customerName:" ",rating:5}).success,false);
 assert.equal(CustomerReviewSelectionInputSchema.safeParse({reviewIds:["d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b","d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b"]}).success,false);
 assert.equal(CustomerReviewSnapshotSchema.safeParse({id:"d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b",customerName:"A customer",rating:5,photoUrl:null,createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z"}).success,true);
});
test("public product rating summaries carry isolated published product and menu-item identities",()=>{
 const productId="d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b";
 assert.equal(PublicRatingSummariesSchema.safeParse({enabled:true,products:[{productId,averageRating:4.5,total:2}],menuItems:[{menuCategoryId:"coffee",menuItemId:"buna",averageRating:4,total:1}]}).success,true);
 assert.equal(PublicRatingSummariesSchema.safeParse({enabled:true,products:[{productId,averageRating:5.5,total:1}],menuItems:[]}).success,false);
 assert.equal(PublicRatingSummariesSchema.safeParse({enabled:true,products:[{productId,averageRating:4,total:-1}],menuItems:[]}).success,false);
});
