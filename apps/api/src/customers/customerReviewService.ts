import { randomUUID } from "node:crypto";
import type { CustomerReviewInput, CustomerReviewPhoto, CustomerReview } from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { requireEnabledFeature } from "../entitlements/entitlementService.js";
import { assertCustomerWebsiteContentEditingAllowed } from "./customerService.js";
import { inspectWebsiteImage, MAX_MEDIA_FILE_BYTES } from "../media/imageValidation.js";
import { discardImage, imageLocationColumns, loadImage, locationValues, storeImage, type StoredImageRow } from "../media/publicImages.js";
import type { MediaStorage } from "../media/mediaStorage.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type Row = { id:string; customer_name:string; rating:number; photo_asset_id:string|null; photo_created_at:Date|string|null; created_at:Date|string; updated_at:Date|string };
const iso=(d:Date|string)=>new Date(d).toISOString();

async function listIn(tx: DatabaseQueryExecutor, ownerId:string):Promise<CustomerReview[]> {
  const result=await tx.query<Row>(`SELECT r.id,r.customer_name,r.rating,r.photo_asset_id,a.created_at AS photo_created_at,r.created_at,r.updated_at,
    COALESCE(jsonb_agg(jsonb_build_object('id',w.id,'slug',w.slug,'businessName',COALESCE(d.content->>'businessName',d.content->'identity'->>'name')) ORDER BY w.slug) FILTER (WHERE w.id IS NOT NULL),'[]'::jsonb) AS websites
    FROM public.customer_review_library r LEFT JOIN public.media_assets a ON a.id=r.photo_asset_id AND a.owner_user_id=r.owner_user_id
    LEFT JOIN public.website_customer_review_selections s ON s.review_id=r.id AND s.owner_user_id=r.owner_user_id
    LEFT JOIN public.websites w ON w.id=s.website_id LEFT JOIN public.website_drafts d ON d.website_id=w.id WHERE r.owner_user_id=$1 GROUP BY r.id,a.created_at ORDER BY r.created_at DESC,r.id`,[ownerId]);
  return result.rows.map((row:any)=>({id:row.id,customerName:row.customer_name,rating:Number(row.rating),photoAssetId:row.photo_asset_id,photoUrl:row.photo_asset_id?`/api/v1/customer/reviews/photos/${row.photo_asset_id}?v=${new Date(row.photo_created_at).getTime()}`:null,createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),websites:row.websites}));
}
export async function listCustomerReviews(ownerId:string,getPool:GetPool):Promise<{reviews:CustomerReview[]}>{
  return withTransaction(async tx=>{await requireEnabledFeature(tx,ownerId,"customer_reviews");return {reviews:await listIn(tx,ownerId)};},getPool);
}
export async function saveCustomerReview(ownerId:string,id:string|undefined,input:CustomerReviewInput,getPool:GetPool):Promise<CustomerReview>{
 return withTransaction(async tx=>{await assertCustomerWebsiteContentEditingAllowed(tx,ownerId);await requireEnabledFeature(tx,ownerId,"customer_reviews");
  if(input.photoAssetId){const photo=await tx.query("SELECT id FROM public.media_assets WHERE owner_user_id=$1 AND id=$2",[ownerId,input.photoAssetId]);if(!photo.rows[0])throw new ApiError(422,"REVIEW_PHOTO_INVALID","The selected review photo is unavailable.");}
  let reviewId=id;
  if(id){const result=await tx.query(`UPDATE public.customer_review_library SET customer_name=$3,rating=$4,photo_asset_id=$5,updated_at=clock_timestamp() WHERE owner_user_id=$1 AND id=$2 RETURNING id`,[ownerId,id,input.customerName,input.rating,input.photoAssetId??null]);if(!result.rows[0])throw new ApiError(404,"CUSTOMER_REVIEW_NOT_FOUND","The review was not found.");}
  else {const result=await tx.query<{id:string}>(`INSERT INTO public.customer_review_library(owner_user_id,customer_name,rating,photo_asset_id) VALUES($1,$2,$3,$4) RETURNING id`,[ownerId,input.customerName,input.rating,input.photoAssetId??null]);reviewId=result.rows[0]!.id;}
  const saved=(await listIn(tx,ownerId)).find(r=>r.id===reviewId);if(!saved)throw new Error("Saved review was not returned.");return saved;
 },getPool);
}
export async function deleteCustomerReview(ownerId:string,id:string,getPool:GetPool):Promise<void>{await withTransaction(async tx=>{await assertCustomerWebsiteContentEditingAllowed(tx,ownerId);await requireEnabledFeature(tx,ownerId,"customer_reviews");const selected=await tx.query<{website_id:string}>("SELECT website_id FROM public.website_customer_review_selections WHERE owner_user_id=$1 AND review_id=$2 FOR UPDATE",[ownerId,id]);const r=await tx.query("DELETE FROM public.customer_review_library WHERE owner_user_id=$1 AND id=$2",[ownerId,id]);if(!r.rowCount)throw new ApiError(404,"CUSTOMER_REVIEW_NOT_FOUND","The review was not found.");for(const {website_id} of selected.rows)await tx.query(`UPDATE public.website_drafts SET content=jsonb_set(jsonb_set(content,'{customerReviews,selectedReviewIds}',COALESCE((SELECT jsonb_agg(selected_id) FROM jsonb_array_elements_text(COALESCE(content#>'{customerReviews,selectedReviewIds}','[]'::jsonb)) AS selected_id WHERE selected_id<>$2::text),'[]'::jsonb),true),'{customerReviews,items}','[]'::jsonb,true),revision=revision+1,updated_by_user_id=$3,updated_at=clock_timestamp() WHERE website_id=$1 AND content ? 'customerReviews'`,[website_id,id,ownerId]);},getPool);}
export async function uploadCustomerReviewPhoto(ownerId:string,bytes:Buffer,storage:MediaStorage,getPool:GetPool):Promise<CustomerReviewPhoto>{
 if(bytes.length<1||bytes.length>MAX_MEDIA_FILE_BYTES)throw new ApiError(413,"IMAGE_SIZE_UNSUPPORTED","Images must be no larger than 5 MiB.");const image=inspectWebsiteImage(bytes);const id=randomUUID();const stored=await storeImage(storage,{kind:"customer-library",customerAccountId:ownerId},id,bytes,image);
 try{return await withTransaction(async tx=>{await assertCustomerWebsiteContentEditingAllowed(tx,ownerId);await requireEnabledFeature(tx,ownerId,"customer_reviews");const row=await tx.query<Row>(`INSERT INTO public.media_assets(id,website_id,owner_user_id,provider,storage_key,media_type,width,height,size_bytes,created_by_user_id,cloudinary_public_id,cloudinary_version,cloudinary_format)
 VALUES($1,NULL,$2,$8,$3,$4,$5,$6,$7,$2,$9,$10,$11) RETURNING id,created_at`,[id,ownerId,stored.storageKey,image.mediaType,image.width,image.height,bytes.length,...locationValues(stored,"local")]);const created=row.rows[0]!.created_at;return {id,mediaType:image.mediaType,width:image.width,height:image.height,sizeBytes:bytes.length,imageUrl:`/api/v1/customer/reviews/photos/${id}?v=${new Date(created).getTime()}`,createdAt:iso(created)};},getPool);}catch(error){await discardImage(storage,stored).catch(()=>undefined);throw error;}
}
export async function readCustomerReviewPhoto(ownerId:string,id:string,storage:MediaStorage,getPool:GetPool){const row=await withTransaction(async tx=>{await requireEnabledFeature(tx,ownerId,"customer_reviews");const r=await tx.query<StoredImageRow>(`SELECT storage_key,media_type,${imageLocationColumns()} FROM public.media_assets WHERE owner_user_id=$1 AND id=$2`,[ownerId,id]);return r.rows[0];},getPool);if(!row)throw new ApiError(404,"MEDIA_NOT_FOUND","The requested image was not found.");return loadImage(row,storage);}
