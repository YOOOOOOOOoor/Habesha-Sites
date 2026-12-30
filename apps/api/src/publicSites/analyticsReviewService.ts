import { randomBytes, randomUUID, createHmac } from "node:crypto";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { enforceCustomerLifecycle } from "../customers/customerLifecycleService.js";
import { customerCanWriteWebsite, customerHasRestrictedTrialWrites } from "../customers/customerAccessPolicy.js";
import { getAdminBusinessPlusGrantStatus, isAdminBusinessPlusGrantInPaidWindow } from "../subscriptions/adminBusinessPlusGrant.js";
import { resolveWebsiteEntitlements, featureValue, requireEnabledFeature } from "../entitlements/entitlementService.js";
import { env } from "../config/env.js";
import { enforceEngagementRateLimit } from "../customers/engagementService.js";
import { canCustomerAccessWebsite } from "../auth/websiteAuthorization.js";
import { PUBLIC_WEBSITE_ACCESS_SQL } from "./publicWebsiteLifecycle.js";

type GetPool = () => Pick<ManagedDatabasePool,"connect">;
type ReviewTarget = { productId?: string; menuCategoryId?: string; menuItemId?: string };
const localKey=randomBytes(32);
const keyed = (value:string) => createHmac("sha256",env.SESSION_SECRET || localKey).update(value).digest("hex");
function featureEnabled(value:unknown){ return value === true; }
async function resolvePublishedOwner(tx: import("../database/pool.js").DatabaseQueryExecutor, slug:string) {
 const r=await tx.query<{id:string;owner_id:string}>(`SELECT site.id,owner.user_id owner_id FROM public.websites site
 JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
 JOIN public.website_memberships owner ON owner.website_id=site.id AND owner.role='owner'
 JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=owner.user_id
 WHERE site.slug=$1 AND ${PUBLIC_WEBSITE_ACCESS_SQL}`,[slug]);
 if(!r.rows[0])throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website is not available.");
 return r.rows[0];
}
export async function trackPublicView(slug:string,path:string,referrer:string|undefined,device:string,visitor:string,session:string,sourceAddress:string,getPool:GetPool,item?:{categoryId:string;itemId:string;name:string}){
 await enforceEngagementRateLimit(sourceAddress,"analytics_track",getPool);
 await withTransaction(async tx=>{
  await tx.query(`WITH cleanup_due AS (
    INSERT INTO public.website_analytics_retention_state(singleton,last_cleaned_at) VALUES(true,clock_timestamp())
    ON CONFLICT(singleton) DO UPDATE SET last_cleaned_at=clock_timestamp()
    WHERE public.website_analytics_retention_state.last_cleaned_at < clock_timestamp()-interval '1 day'
    RETURNING singleton
   ) DELETE FROM public.website_analytics_events WHERE occurred_at < clock_timestamp()-interval '13 months'
     AND EXISTS(SELECT 1 FROM cleanup_due)`);
  const site=await resolvePublishedOwner(tx,slug);
  let trackedItem=item;
  if (item) {
   const current=await tx.query<{name:string}>(`SELECT item->>'name' AS name
    FROM public.websites site
    JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(version.content_snapshot #> '{menu,categories}','[]'::jsonb)) category
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(category->'items','[]'::jsonb)) item
    WHERE site.id=$1 AND category->>'id'=$2 AND item->>'id'=$3 LIMIT 1`,[site.id,item.categoryId,item.itemId]);
   trackedItem=current.rows[0]?.name ? { ...item, name: String(current.rows[0].name) } : undefined;
  }
  let source="direct";
  if(referrer){try{const host=new URL(referrer).hostname.toLowerCase();if(/google|bing|yahoo|duckduckgo|baidu/u.test(host))source="search";else if(/facebook|instagram|tiktok|linkedin|twitter|x\.com|youtube/u.test(host))source="social";else source="referral";}catch{source="direct";}}
  await tx.query(`INSERT INTO public.website_analytics_events(website_id,visitor_hash,session_hash,page_path,source_category,device_category,menu_category_id,menu_item_id,menu_item_name)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[site.id,keyed(`${site.id}:${visitor}`),keyed(`${site.id}:${session}`),path,source,device,trackedItem?.categoryId??null,trackedItem?.itemId??null,trackedItem?.name??null]);
 },getPool);
}
export type CustomerAnalyticsRange="7d"|"30d"|"90d"|"year"|"all";
export type CustomerAnalyticsMode="normal"|"detailed";
export function resolveCustomerAnalyticsDates(range:CustomerAnalyticsRange,now=new Date()){
 const end=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
 const days=range==="7d"?7:range==="30d"?30:range==="90d"?90:range==="year"?undefined:1;
 const start=range==="all"?new Date(Date.UTC(1970,0,1)):days===undefined?new Date(Date.UTC(end.getUTCFullYear(),0,1)):new Date(end.getTime()-(days-1)*86400000);
 return {from:start.toISOString().slice(0,10),to:end.toISOString().slice(0,10),days:Math.round((end.getTime()-start.getTime())/86400000)+1};
}
function dateValue(value:string){return new Date(`${value}T00:00:00.000Z`);}
function dateText(value:Date){return value.toISOString().slice(0,10);}
export function aggregateTrafficBuckets(from:string,to:string,range:CustomerAnalyticsRange,mode:CustomerAnalyticsMode,rows:Array<{date:string;pageViews:number}>){
 const start=dateValue(from); const end=dateValue(to); const days=Math.round((end.getTime()-start.getTime())/86400000)+1;
 const interval: "daily"|"weekly"|"biweekly"|"monthly" = mode==="detailed" ? (range==="year"?"biweekly":range==="all"?(days<=180?"daily":days<=730?"weekly":"monthly"):"daily") : (range==="7d"?"daily":range==="year"||range==="all"?"monthly":"weekly");
 const step=interval==="daily"?1:interval==="weekly"?7:interval==="biweekly"?14:0;
 const counts=new Map(rows.map((row)=>[row.date,Number(row.pageViews)]));
 const result:Array<{date:string;endDate:string;pageViews:number}>=[];
 for(let cursor=new Date(start);cursor<=end;){
  const bucketStart=new Date(cursor); let bucketEnd=new Date(cursor);
  if(interval==="monthly") bucketEnd=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,0)); else bucketEnd.setUTCDate(bucketEnd.getUTCDate()+step-1);
  if(bucketEnd>end) bucketEnd=new Date(end);
  let total=0; for(const [date,count] of counts){const d=dateValue(date);if(d>=bucketStart&&d<=bucketEnd)total+=count;}
  result.push({date:dateText(bucketStart),endDate:dateText(bucketEnd),pageViews:total});
  cursor=interval==="monthly"?new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,1)):new Date(bucketEnd); cursor.setUTCDate(cursor.getUTCDate()+(interval==="monthly"?0:1));
 }
 return {interval,traffic:result};
}
async function getEcommerceAnalytics(c: import("../database/pool.js").DatabaseQueryExecutor,websiteId:string,from:string,to:string,range:CustomerAnalyticsRange,mode:CustomerAnalyticsMode){
 const filter="website_id=$1 AND created_at >= ($2::date::timestamp AT TIME ZONE 'UTC') AND created_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'UTC')";
 const values=[websiteId,from,to];
 const totals=await c.query<Record<string,unknown>>(`SELECT count(*)::int total_orders,
   count(*) FILTER(WHERE status<>'cancelled')::int sale_orders,
   COALESCE(sum(total) FILTER(WHERE status<>'cancelled'),0)::text total_sales,
   COALESCE(sum((SELECT COALESCE(sum(item.quantity),0) FROM public.website_order_items item WHERE item.website_id=orders.website_id AND item.order_id=orders.id)) FILTER(WHERE status<>'cancelled'),0)::int products_sold,
   count(*) FILTER(WHERE status='new')::int new_orders,
   count(*) FILTER(WHERE status='fulfilled')::int fulfilled_orders
   FROM public.website_orders orders WHERE ${filter}`,values);
 const status=await c.query<Record<string,unknown>>(`SELECT status,count(*)::int count FROM public.website_orders WHERE ${filter} GROUP BY status`,values);
 const productRows=await c.query<Record<string,unknown>>(`SELECT item.product_id,item.product_name,sum(item.quantity)::int units_sold,COALESCE(sum(item.line_subtotal),0)::text revenue
   FROM public.website_order_items item JOIN public.website_orders orders ON orders.website_id=item.website_id AND orders.id=item.order_id
   WHERE orders.website_id=$1 AND orders.created_at >= ($2::date::timestamp AT TIME ZONE 'UTC') AND orders.created_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'UTC') AND orders.status<>'cancelled'
   GROUP BY item.product_id,item.product_name ORDER BY units_sold DESC,sum(item.line_subtotal) DESC,item.product_name,item.product_id LIMIT 20`,values);
 const daily=await c.query<Record<string,unknown>>(`SELECT (created_at AT TIME ZONE 'UTC')::date::text date,count(*)::int orders,
   COALESCE(sum(total) FILTER(WHERE status<>'cancelled'),0)::text sales FROM public.website_orders WHERE ${filter} GROUP BY 1 ORDER BY 1`,values);
 const recent=await c.query<Record<string,unknown>>(`SELECT orders.public_reference,orders.status,orders.total::text total,orders.created_at,
   COALESCE((SELECT sum(item.quantity) FROM public.website_order_items item WHERE item.website_id=orders.website_id AND item.order_id=orders.id),0)::int item_count
   FROM public.website_orders orders WHERE ${filter} ORDER BY orders.created_at DESC,orders.id DESC LIMIT 10`,values);
 const summary=totals.rows[0]??{};
 const totalSales=Number(summary.total_sales??0),saleOrders=Number(summary.sale_orders??0);
 const dailyRows=daily.rows.map(row=>({date:String(row.date),orders:Number(row.orders),sales:Number(row.sales)}));
 const buckets=aggregateTrafficBuckets(from,to,range,mode,dailyRows.map(row=>({date:row.date,pageViews:row.orders})));
 const orderTrend=buckets.traffic.map(bucket=>({date:bucket.date,endDate:bucket.endDate,orders:bucket.pageViews,
   sales:dailyRows.filter(row=>row.date>=bucket.date&&row.date<=(bucket.endDate??bucket.date)).reduce((sum,row)=>sum+row.sales,0)}));
 return {
  totalOrders:Number(summary.total_orders??0),totalSales,averageOrderValue:saleOrders?totalSales/saleOrders:0,
  productsSold:Number(summary.products_sold??0),newOrders:Number(summary.new_orders??0),fulfilledOrders:Number(summary.fulfilled_orders??0),
  statusCounts:["new","confirmed","fulfilled","cancelled"].map(key=>({status:key,count:Number(status.rows.find(row=>row.status===key)?.count??0)})),
  productPerformance:productRows.rows.map(row=>({productId:row.product_id===null?null:String(row.product_id),productName:String(row.product_name),unitsSold:Number(row.units_sold),revenue:Number(row.revenue)})),
  orderTrend,recentOrders:recent.rows.map(row=>({publicReference:String(row.public_reference),status:String(row.status),total:Number(row.total),createdAt:new Date(row.created_at as Date|string).toISOString(),itemCount:Number(row.item_count)})),
 };
}
export async function getAnalytics(ownerId:string,websiteId:string,range:CustomerAnalyticsRange,getPool:GetPool,now=new Date(),mode:CustomerAnalyticsMode="normal"){
 const c=await getPool().connect();try{
  const member=await c.query<{role:string;owner_id:string;is_store:boolean}>("SELECT member.role,owner.user_id AS owner_id,'ecommerce-brutalist' IN (COALESCE(draft.catalog_template_id,''),COALESCE(version.catalog_template_id,'')) AS is_store FROM public.website_memberships member JOIN public.website_memberships owner ON owner.website_id=member.website_id AND owner.role='owner' JOIN public.users owner_account ON owner_account.id=owner.user_id AND owner_account.is_active=true JOIN public.websites site ON site.id=member.website_id LEFT JOIN public.website_drafts draft ON draft.website_id=site.id LEFT JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id WHERE member.website_id=$1 AND member.user_id=$2",[websiteId,ownerId]);
  const role=member.rows[0]?.role;
  if((role!=="owner"&&role!=="editor"&&role!=="viewer")||!canCustomerAccessWebsite(role,"GET","analytics"))throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website was not found.");
  const entitlements=await resolveWebsiteEntitlements(member.rows[0]!.owner_id,websiteId,c);
  const enabled=featureValue(entitlements,"visitor_analytics")===true;
  // A store counts before it is published too: the portal recognises it from its draft.
  const ecommerceSite=member.rows[0]!.is_store===true;
  let {from,to,days}=resolveCustomerAnalyticsDates(range,now);
  if(range==="all"&&enabled){
   const earliest=await c.query<{date:string}>("SELECT min((occurred_at AT TIME ZONE 'UTC')::date)::text date FROM public.website_analytics_events WHERE website_id=$1",[websiteId]);
   if(earliest.rows[0]?.date){from=String(earliest.rows[0].date);days=Math.round((dateValue(to).getTime()-dateValue(from).getTime())/86400000)+1;} else {from=to;days=1;}
  }
  if(range==="all"&&ecommerceSite){
   const earliestOrder=await c.query<{date:string}>("SELECT min((created_at AT TIME ZONE 'UTC')::date)::text date FROM public.website_orders WHERE website_id=$1",[websiteId]);
   if(earliestOrder.rows[0]?.date){if(!enabled||dateValue(String(earliestOrder.rows[0].date))<dateValue(from))from=String(earliestOrder.rows[0].date);days=Math.round((dateValue(to).getTime()-dateValue(from).getTime())/86400000)+1;}
   else if(!enabled){from=to;days=1;}
  }
  const ecommerce=ecommerceSite?await getEcommerceAnalytics(c,websiteId,from,to,range,mode):undefined;
  if(!enabled)return {enabled,from,to,range,mode,interval:"daily" as const,pageViews:0,estimatedUniqueVisitors:0,sessions:0,productMenuItemViews:0,averageViewsPerDay:0,traffic:[],weekdayTraffic:Array.from({length:7},(_,index)=>({weekday:index+1,pageViews:0})),hourlyTraffic:Array.from({length:24},(_,hour)=>({hour,pageViews:0})),topPages:[],topItems:[],sources:[],devices:[],...(ecommerce?{ecommerce}:{})};
  const values=[websiteId,from,to];
  const timeFilter="website_id=$1 AND occurred_at >= ($2::date::timestamp AT TIME ZONE 'UTC') AND occurred_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'UTC')";
  // A checked-out pg client can execute only one statement at a time. Keep
  // these reads on the same client, but issue them in order rather than using
  // Promise.all (which causes pg's concurrent-query warning and can associate
  // an error with the wrong analytics query).
  const totals=await c.query<Record<string,unknown>>(`SELECT count(*)::int page_views,count(DISTINCT visitor_hash)::int visitors,count(DISTINCT session_hash)::int sessions FROM public.website_analytics_events WHERE ${timeFilter}`,values);
  const traffic=await c.query<Record<string,unknown>>(`SELECT (occurred_at AT TIME ZONE 'UTC')::date::text date,count(*)::int page_views FROM public.website_analytics_events WHERE ${timeFilter} GROUP BY 1 ORDER BY 1`,values);
  const pages=await c.query<Record<string,unknown>>(`SELECT page_path path,count(*)::int views FROM public.website_analytics_events WHERE ${timeFilter} AND page_path<>'/menu/item' AND page_path NOT LIKE '/products/%' GROUP BY page_path ORDER BY views DESC,page_path LIMIT 10`,values);
  const items=await c.query<Record<string,unknown>>(`SELECT page_path path,count(*)::int views FROM public.website_analytics_events WHERE ${timeFilter} AND (page_path='/menu/item' OR page_path LIKE '/products/%') GROUP BY page_path ORDER BY views DESC,page_path LIMIT 10`,values);
  const itemViews=await c.query<Record<string,unknown>>(`SELECT count(*)::int count FROM public.website_analytics_events WHERE ${timeFilter} AND (page_path='/menu/item' OR page_path LIKE '/products/%')`,values);
  const sources=await c.query<Record<string,unknown>>(`SELECT source_category category,count(*)::int count FROM public.website_analytics_events WHERE ${timeFilter} GROUP BY 1 ORDER BY 1`,values);
  const devices=await c.query<Record<string,unknown>>(`SELECT device_category category,count(*)::int count FROM public.website_analytics_events WHERE ${timeFilter} GROUP BY 1 ORDER BY 1`,values);
  const weekday=await c.query<Record<string,unknown>>(`SELECT EXTRACT(ISODOW FROM occurred_at AT TIME ZONE 'UTC')::int AS weekday_number,count(*)::int AS page_views FROM public.website_analytics_events WHERE ${timeFilter} GROUP BY 1 ORDER BY 1`,values);
  const hourly=await c.query<Record<string,unknown>>(`SELECT EXTRACT(HOUR FROM occurred_at AT TIME ZONE 'UTC')::int AS hour_number,count(*)::int AS page_views FROM public.website_analytics_events WHERE ${timeFilter} GROUP BY 1 ORDER BY 1`,values);
  const popularMenuItems=await c.query<Record<string,unknown>>(`WITH current_items AS (
    SELECT category->>'id' AS category_id,item->>'id' AS item_id,item->>'name' AS name
    FROM public.websites site
    JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(version.content_snapshot #> '{menu,categories}','[]'::jsonb)) category
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(category->'items','[]'::jsonb)) item
    WHERE site.id=$1
  )
  SELECT event.menu_category_id category_id,event.menu_item_id item_id,
    COALESCE(current_item.name,'Previously deleted item') name,count(*)::int views,
    (current_item.item_id IS NOT NULL) current
  FROM public.website_analytics_events event
  LEFT JOIN current_items current_item ON current_item.category_id=event.menu_category_id AND current_item.item_id=event.menu_item_id
  WHERE ${timeFilter} AND event.menu_item_id IS NOT NULL
  GROUP BY event.menu_category_id,event.menu_item_id,current_item.name,current_item.item_id
  ORDER BY views DESC,name,event.menu_item_id LIMIT 20`,[websiteId,from,to]);
  const popularCategories=await c.query<Record<string,unknown>>(`WITH current_categories AS (
    SELECT category->>'id' AS category_id,category->>'name' AS name
    FROM public.websites site
    JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(version.content_snapshot #> '{menu,categories}','[]'::jsonb)) category
    WHERE site.id=$1
  )
  SELECT event.menu_category_id category_id,COALESCE(current_category.name,'Previously deleted category') name,count(*)::int views,
    (current_category.category_id IS NOT NULL) current
  FROM public.website_analytics_events event
  LEFT JOIN current_categories current_category ON current_category.category_id=event.menu_category_id
  WHERE ${timeFilter} AND event.menu_item_id IS NOT NULL AND event.menu_category_id IS NOT NULL
  GROUP BY event.menu_category_id,current_category.name,current_category.category_id
  ORDER BY views DESC,name,event.menu_category_id LIMIT 20`,[websiteId,from,to]);
  const highestRatedItems=await c.query<Record<string,unknown>>(`WITH current_items AS (
    SELECT category->>'id' AS category_id,item->>'id' AS item_id,item->>'name' AS name
    FROM public.websites site
    JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(version.content_snapshot #> '{menu,categories}','[]'::jsonb)) category
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(category->'items','[]'::jsonb)) item
    WHERE site.id=$1
  )
  SELECT review.menu_category_id category_id,review.menu_item_id item_id,
    COALESCE(current_item.name,review.item_name,'Previously deleted item') name,
    avg(review.rating)::numeric(4,2)::float average_rating,count(*)::int review_count,
    (current_item.item_id IS NOT NULL) current
  FROM public.website_reviews review
  LEFT JOIN current_items current_item ON current_item.category_id=review.menu_category_id AND current_item.item_id=review.menu_item_id
  WHERE review.website_id=$1 AND review.menu_category_id IS NOT NULL AND review.menu_item_id IS NOT NULL AND review.status='approved' AND review.visible=true
  GROUP BY review.menu_category_id,review.menu_item_id,current_item.name,current_item.item_id,review.item_name
  ORDER BY average_rating DESC,review_count DESC,name,review.menu_item_id LIMIT 20`,[websiteId]);
  // Fixed-length ranges also report the immediately preceding window of the same length, so the
  // dashboard can show period-over-period change from recorded events instead of estimating it.
  let previousPeriod:{from:string;to:string;pageViews:number;estimatedUniqueVisitors:number;sessions:number;productMenuItemViews:number;trackingStartedAt:string|null;traffic:Array<{date:string;pageViews:number}>}|undefined;
  if(range==="7d"||range==="30d"||range==="90d"){
   const previousTo=new Date(dateValue(from).getTime()-86400000); const previousFrom=new Date(previousTo.getTime()-(days-1)*86400000);
   const previousValues=[websiteId,dateText(previousFrom),dateText(previousTo)];
   const previousTotals=await c.query<Record<string,unknown>>(`SELECT count(*)::int page_views,count(DISTINCT visitor_hash)::int visitors,count(DISTINCT session_hash)::int sessions,count(*) FILTER(WHERE page_path='/menu/item' OR page_path LIKE '/products/%')::int item_views FROM public.website_analytics_events WHERE ${timeFilter}`,previousValues);
   const previousTraffic=await c.query<Record<string,unknown>>(`SELECT (occurred_at AT TIME ZONE 'UTC')::date::text date,count(*)::int page_views FROM public.website_analytics_events WHERE ${timeFilter} GROUP BY 1 ORDER BY 1`,previousValues);
   const earliest=await c.query<{date:string|null}>("SELECT min((occurred_at AT TIME ZONE 'UTC')::date)::text date FROM public.website_analytics_events WHERE website_id=$1",[websiteId]);
   const previousCounts=new Map(previousTraffic.rows.map(row=>[String(row.date),Number(row.page_views)]));
   const previousDaily:Array<{date:string;pageViews:number}>=[];
   for(let cursor=new Date(previousFrom);cursor<=previousTo;cursor=new Date(cursor.getTime()+86400000)){const key=dateText(cursor);previousDaily.push({date:key,pageViews:previousCounts.get(key)??0});}
   const previousRow=previousTotals.rows[0]??{};
   previousPeriod={from:dateText(previousFrom),to:dateText(previousTo),pageViews:Number(previousRow.page_views??0),estimatedUniqueVisitors:Number(previousRow.visitors??0),sessions:Number(previousRow.sessions??0),productMenuItemViews:Number(previousRow.item_views??0),trackingStartedAt:earliest.rows[0]?.date?String(earliest.rows[0].date):null,traffic:previousDaily};
  }
  const pageViews=Number(totals.rows[0]?.page_views??0);
  const bucketed=aggregateTrafficBuckets(from,to,range,mode,traffic.rows.map(x=>({date:String(x.date),pageViews:Number(x.page_views)})));
  const weekdayCounts=new Map(weekday.rows.map((row)=>[Number(row.weekday_number),Number(row.page_views)])); const hourlyCounts=new Map(hourly.rows.map((row)=>[Number(row.hour_number),Number(row.page_views)]));
  return {enabled,from,to,range,mode,interval:bucketed.interval,pageViews,estimatedUniqueVisitors:Number(totals.rows[0]?.visitors??0),sessions:Number(totals.rows[0]?.sessions??0),productMenuItemViews:Number(itemViews.rows[0]?.count??0),averageViewsPerDay:pageViews/days,traffic:bucketed.traffic,weekdayTraffic:Array.from({length:7},(_,index)=>({weekday:index+1,pageViews:weekdayCounts.get(index+1)??0})),hourlyTraffic:Array.from({length:24},(_,hour)=>({hour,pageViews:hourlyCounts.get(hour)??0})),topPages:pages.rows.map(x=>({path:String(x.path),views:Number(x.views)})),topItems:items.rows.map(x=>({path:String(x.path),views:Number(x.views)})),popularMenuItems:popularMenuItems.rows.map(x=>({categoryId:String(x.category_id),itemId:String(x.item_id),name:String(x.name),views:Number(x.views),current:Boolean(x.current)})),popularCategories:popularCategories.rows.map(x=>({categoryId:String(x.category_id),name:String(x.name),views:Number(x.views),current:Boolean(x.current)})),highestRatedItems:highestRatedItems.rows.map(x=>({categoryId:String(x.category_id),itemId:String(x.item_id),name:String(x.name),averageRating:Number(x.average_rating),reviewCount:Number(x.review_count),current:Boolean(x.current)})),sources:sources.rows.map(x=>({category:x.category,count:Number(x.count)})),devices:devices.rows.map(x=>({category:x.category,count:Number(x.count)})),...(previousPeriod?{previousPeriod}:{}),...(ecommerce?{ecommerce}:{})};
 }finally{c.release();}
}
async function findPublishedMenuItem(tx: import("../database/pool.js").DatabaseQueryExecutor,websiteId:string,categoryId:string,itemId:string){
 const item=await tx.query<{name:string}>(`SELECT menu_item->>'name' AS name FROM public.websites site
  JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(version.content_snapshot #> '{menu,categories}','[]'::jsonb)) category
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(category->'items','[]'::jsonb)) menu_item
  WHERE site.id=$1 AND category->>'id'=$2 AND menu_item->>'id'=$3 LIMIT 1`,[websiteId,categoryId,itemId]);
 return item.rows[0]?.name;
}

export async function submitReview(slug:string,input:{rating:number;displayName?:string;body:string}&ReviewTarget,sourceAddress:string,getPool:GetPool){
 const hasProduct=input.productId!==undefined;
 const hasMenuCategory=input.menuCategoryId!==undefined;
 const hasMenuItem=input.menuItemId!==undefined;
 if(!((hasProduct&&!hasMenuCategory&&!hasMenuItem)||(!hasProduct&&hasMenuCategory&&hasMenuItem)))throw new ApiError(400,"INVALID_REVIEW_TARGET","Choose exactly one product or menu item for this review.");
 await enforceEngagementRateLimit(sourceAddress,"review_submit",getPool);
 return withTransaction(async tx=>{
  const site=await resolvePublishedOwner(tx,slug);
  const ent=await resolveWebsiteEntitlements(site.owner_id,site.id,tx);
  if(!featureEnabled(featureValue(ent,"customer_reviews")))throw new ApiError(403,"ENTITLEMENT_REQUIRED","Reviews are not enabled for this website.");
  let itemName:string|null=null;
  if(input.productId){
   const product=await tx.query(`SELECT id FROM public.website_products WHERE website_id=$1 AND id=$2 AND publication_status='published' FOR KEY SHARE`,[site.id,input.productId]);
   if(!product.rows.length)throw new ApiError(404,"PRODUCT_NOT_FOUND","The requested product is not available.");
  }
  if(input.menuCategoryId&&input.menuItemId){
   itemName=await findPublishedMenuItem(tx,site.id,input.menuCategoryId,input.menuItemId)??null;
   if(!itemName)throw new ApiError(404,"MENU_ITEM_NOT_FOUND","The requested menu item is not available.");
  }
  const r=await tx.query<{id:string}>(`INSERT INTO public.website_reviews(website_id,product_id,menu_category_id,menu_item_id,item_name,rating,display_name,body,status,visible)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,'approved',true) RETURNING id`,[site.id,input.productId??null,input.menuCategoryId??null,input.menuItemId??null,itemName,input.rating,input.displayName??null,input.body]);
  return {id:r.rows[0].id,status:"approved" as const,visible:true};
 },getPool);
}
export async function listPublicReviews(slug:string,getPool:GetPool,target:ReviewTarget={}){
 const c=await getPool().connect();try{
  const site=await resolvePublishedOwner(c,slug);const ent=await resolveWebsiteEntitlements(site.owner_id,site.id,c);
  if(!featureEnabled(featureValue(ent,"customer_reviews")))return {enabled:false,reviews:[],averageRating:0,total:0};
  if(Boolean(target.menuCategoryId)!==Boolean(target.menuItemId)||(target.productId&&target.menuCategoryId))throw new ApiError(400,"INVALID_REVIEW_TARGET","Choose one product or menu item for these reviews.");
  let scope="product_id IS NULL AND menu_category_id IS NULL AND menu_item_id IS NULL";
  let values:unknown[]=[site.id];
  if(target.productId){
   const product=await c.query(`SELECT id FROM public.website_products WHERE website_id=$1 AND id=$2 AND publication_status='published'`,[site.id,target.productId]);
   if(!product.rows.length)throw new ApiError(404,"PRODUCT_NOT_FOUND","The requested product is not available.");
   scope="product_id=$2";values=[site.id,target.productId];
  }else if(target.menuCategoryId&&target.menuItemId){
   const item=await findPublishedMenuItem(c,site.id,target.menuCategoryId,target.menuItemId);
   if(!item)throw new ApiError(404,"MENU_ITEM_NOT_FOUND","The requested menu item is not available.");
   scope="menu_category_id=$2 AND menu_item_id=$3";values=[site.id,target.menuCategoryId,target.menuItemId];
  }
  const r=await c.query<Record<string,unknown>>(`SELECT id,rating,display_name,body,status,visible,created_at,moderated_at FROM public.website_reviews WHERE website_id=$1 AND ${scope} AND status='approved' AND visible=true ORDER BY created_at DESC,id DESC LIMIT 100`,values);
  const total=Number((await c.query<{total:number}>(`SELECT count(*)::int total FROM public.website_reviews WHERE website_id=$1 AND ${scope} AND status='approved' AND visible=true`,values)).rows[0]?.total??0);
  const average=Number((await c.query<{avg:string|null}>(`SELECT avg(rating)::numeric(4,2)::text avg FROM public.website_reviews WHERE website_id=$1 AND ${scope} AND status='approved' AND visible=true`,values)).rows[0]?.avg??0);
  return {enabled:true,reviews:r.rows.map(x=>({id:String(x.id),rating:Number(x.rating),displayName:x.display_name===null?null:String(x.display_name),body:String(x.body),status:String(x.status),visible:Boolean(x.visible),createdAt:new Date(x.created_at as Date|string).toISOString(),moderatedAt:x.moderated_at===null?null:new Date(x.moderated_at as Date|string).toISOString()})),averageRating:average,total};
 }finally{c.release();}
}
export async function listPublicRatingSummaries(slug:string,getPool:GetPool){
 const c=await getPool().connect();try{
  const site=await resolvePublishedOwner(c,slug);const ent=await resolveWebsiteEntitlements(site.owner_id,site.id,c);
  if(!featureEnabled(featureValue(ent,"customer_reviews")))return {enabled:false,products:[],menuItems:[]};
  const r=await c.query<Record<string,unknown>>(`WITH published_menu AS (
    SELECT category->>'id' AS menu_category_id, item->>'id' AS menu_item_id
    FROM public.websites site
    JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(version.content_snapshot #> '{menu,categories}','[]'::jsonb)) category
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(category->'items','[]'::jsonb)) item
    WHERE site.id=$1
   ), summaries AS (
    SELECT 'product'::text AS target_type, product.id AS product_id, NULL::text AS menu_category_id, NULL::text AS menu_item_id,
      avg(review.rating)::numeric(4,2)::text AS average_rating, count(*)::int AS total
    FROM public.website_reviews review
    JOIN public.website_products product ON product.website_id=review.website_id AND product.id=review.product_id AND product.publication_status='published'
    WHERE review.website_id=$1 AND review.product_id IS NOT NULL AND review.status='approved' AND review.visible=true
    GROUP BY product.id
    UNION ALL
    SELECT 'menu_item'::text AS target_type, NULL::uuid AS product_id, review.menu_category_id, review.menu_item_id,
      avg(review.rating)::numeric(4,2)::text AS average_rating, count(*)::int AS total
    FROM public.website_reviews review
    JOIN published_menu item ON item.menu_category_id=review.menu_category_id AND item.menu_item_id=review.menu_item_id
    WHERE review.website_id=$1 AND review.menu_item_id IS NOT NULL AND review.status='approved' AND review.visible=true
    GROUP BY review.menu_category_id, review.menu_item_id
   ) SELECT target_type,product_id,menu_category_id,menu_item_id,average_rating,total FROM summaries`,[site.id]);
  const products=r.rows.filter(row=>row.target_type==="product").map(row=>({productId:String(row.product_id),averageRating:Number(row.average_rating),total:Number(row.total)}));
  const menuItems=r.rows.filter(row=>row.target_type==="menu_item").map(row=>({menuCategoryId:String(row.menu_category_id),menuItemId:String(row.menu_item_id),averageRating:Number(row.average_rating),total:Number(row.total)}));
  return {enabled:true,products,menuItems};
 }finally{c.release();}
}
export async function listOwnerReviews(ownerId:string,websiteId:string,status:string|undefined,getPool:GetPool){
 const c=await getPool().connect();try{
  const r=await c.query<Record<string,unknown>>(`SELECT review.id,review.product_id,product.name product_name,product.slug product_slug,review.menu_category_id,review.menu_item_id,review.item_name,review.rating,review.display_name,review.body,review.status,review.visible,review.created_at,review.moderated_at
   FROM public.website_reviews review JOIN public.website_memberships membership ON membership.website_id=review.website_id AND membership.role='owner' AND membership.user_id=$1
   JOIN public.users owner_account ON owner_account.id=membership.user_id AND owner_account.is_active=true
   LEFT JOIN public.website_products product ON product.website_id=review.website_id AND product.id=review.product_id
   WHERE review.website_id=$2 AND ($3::text IS NULL OR review.status=$3) ORDER BY review.created_at DESC,review.id DESC LIMIT 100`,[ownerId,websiteId,status??null]);
  const hasOwner=await c.query(`SELECT 1 FROM public.website_memberships membership JOIN public.users owner_account
    ON owner_account.id=membership.user_id AND owner_account.is_active=true
    WHERE membership.website_id=$1 AND membership.user_id=$2 AND membership.role='owner'`,[websiteId,ownerId]);if(!hasOwner.rows.length)throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website was not found.");
  await requireEnabledFeature(c,ownerId,"customer_reviews",websiteId);
  return r.rows.map(x=>({id:String(x.id),targetType:typeof x.product_id==="string"?"product":typeof x.menu_item_id==="string"?"menu_item":"website",targetId:typeof x.product_id==="string"?x.product_id:typeof x.menu_item_id==="string"?`${String(x.menu_category_id)}/${String(x.menu_item_id)}`:null,targetName:typeof x.product_name==="string"?x.product_name:typeof x.item_name==="string"?x.item_name:null,productId:typeof x.product_id==="string"?x.product_id:null,productName:typeof x.product_name==="string"?x.product_name:null,productSlug:typeof x.product_slug==="string"?x.product_slug:null,menuCategoryId:typeof x.menu_category_id==="string"?x.menu_category_id:null,menuItemId:typeof x.menu_item_id==="string"?x.menu_item_id:null,rating:Number(x.rating),displayName:x.display_name===null?null:String(x.display_name),body:String(x.body),status:String(x.status),visible:Boolean(x.visible),createdAt:new Date(x.created_at as Date|string).toISOString(),moderatedAt:x.moderated_at===null?null:new Date(x.moderated_at as Date|string).toISOString()}));
 }finally{c.release();}
}
export async function moderateReview(actorId:string,websiteId:string,reviewId:string,status:"approved"|"hidden",getPool:GetPool){
 return withTransaction(async tx=>{
  const site=await tx.query(`SELECT 1 FROM public.website_memberships membership JOIN public.users owner_account
    ON owner_account.id=membership.user_id AND owner_account.is_active=true
    WHERE membership.website_id=$1 AND membership.user_id=$2 AND membership.role='owner'`,[websiteId,actorId]);if(!site.rows.length)throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website was not found.");
  const lifecycle=await enforceCustomerLifecycle(actorId,tx);if(!customerCanWriteWebsite(lifecycle,"reviews"))throw new ApiError(403,"CUSTOMER_EDITING_UNAVAILABLE","Review moderation is unavailable in the current account state.");
  // Ordinary trials only receive the temporary content/media/catalog/publish permissions enforced by the website route
  // gate; keep owner-only review moderation outside the trial here as well, independent of router mount order.
  const grant=lifecycle.trialState==="active"?await getAdminBusinessPlusGrantStatus(tx,actorId):null;
  if(customerHasRestrictedTrialWrites({trialState:lifecycle.trialState,subscriptionPlanKey:lifecycle.subscriptionPlanKey??null,subscriptionState:lifecycle.subscriptionState,currentPeriodIsAdminBusinessPlusGrant:lifecycle.subscriptionState==="active"&&isAdminBusinessPlusGrantInPaidWindow(grant)}))throw new ApiError(403,"CUSTOMER_EDITING_UNAVAILABLE","Review moderation is unavailable during a trial.");
  await requireEnabledFeature(tx,actorId,"customer_reviews",websiteId);
  const r=await tx.query("UPDATE public.website_reviews SET status=$3,visible=($3='approved'),moderated_by_user_id=$4,moderated_at=clock_timestamp() WHERE website_id=$1 AND id=$2 RETURNING id",[websiteId,reviewId,status,actorId]);if(!r.rows.length)throw new ApiError(404,"REVIEW_NOT_FOUND","The review was not found.");
  await tx.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,$4,'customer_review',$5)",[randomUUID(),websiteId,actorId,`review.${status}`,reviewId]);
  return {id:reviewId,status};
 },getPool);
}
