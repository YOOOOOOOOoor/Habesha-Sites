import { parseWebsiteTemplateContent } from "@habesha/contracts";
import { GeneratedTemplateDesignConfigSchema } from "@habesha/contracts";
import { PersonalBuiltInTemplateIdSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { getApiDatabasePool } from "../database/pool.js";
import { featureValue, resolveWebsiteEntitlements } from "../entitlements/entitlementService.js";
import { PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL } from "./publicWebsiteLifecycle.js";
import type { PublicWebsiteResolution, PublicWebsiteService } from "./publicWebsiteService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

/** Resolves a public website exclusively from its current immutable version snapshot. */
export function createDatabasePublicWebsiteService(getPool: GetPool = getApiDatabasePool): PublicWebsiteService {
  return {
    async resolveBySlug(slug): Promise<PublicWebsiteResolution> {
      const client = await getPool().connect();
      let discard: Error | undefined;
      try {
        const result = await client.query(
          `SELECT site.id AS website_id,site.status, site.expires_at, owner.user_id AS owner_id,
             (site.expires_at IS NOT NULL AND site.expires_at <= transaction_timestamp()) AS is_expired,
             ${PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL} AS lifecycle_accessible,
             version.id AS version_id, version.content_snapshot, version.generated_design_config, version.catalog_template_id
           FROM public.websites AS site
           JOIN public.website_memberships owner ON owner.website_id=site.id AND owner.role='owner'
           JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=owner.user_id
           LEFT JOIN public.website_versions AS version
             ON version.website_id = site.id AND version.id = site.published_version_id
           WHERE site.slug = $1`,
          [slug],
        );
        const row = result.rows[0] as { website_id:string;status: "active" | "suspended"; is_expired: boolean; lifecycle_accessible:boolean; owner_id:string; version_id: string | null; content_snapshot: unknown; generated_design_config?: unknown; catalog_template_id?: string | null } | undefined;
        if (!row) return { state: "not-found" };
        if (row.status === "suspended") return { state: "suspended" };
        if (row.lifecycle_accessible === false) return { state: "suspended" };
        if (row.is_expired) return { state: "expired" };
        if (row.version_id === null || row.content_snapshot === null) return { state: "unpublished" };
        const shared = SharedWebsiteContentV1Schema.safeParse(row.content_snapshot);
        if (shared.success) {
          if (row.catalog_template_id !== "restaurant-heritage" && row.catalog_template_id !== "restaurant-modern") throw new Error("Shared website content does not match its saved catalog identity.");
          const entitlements = await resolveWebsiteEntitlements(row.owner_id,row.website_id,client);
          const generatedDesignConfig = row.generated_design_config == null ? undefined : GeneratedTemplateDesignConfigSchema.parse(row.generated_design_config);
          return { state: "published", data: { slug, content: shared.data, catalogTemplateId: row.catalog_template_id ?? null, ...(generatedDesignConfig ? { generatedDesignConfig } : {}), platformBrandingEnabled: featureValue(entitlements, "remove_branding") !== true } };
        }
        const personal = PersonalWebsiteContentV1Schema.safeParse(row.content_snapshot);
        if (personal.success) {
          if (!PersonalBuiltInTemplateIdSchema.safeParse(row.catalog_template_id).success) throw new Error("Personal website content does not match its saved catalog identity.");
          const entitlements = await resolveWebsiteEntitlements(row.owner_id,row.website_id,client);
          const catalogTemplateId = PersonalBuiltInTemplateIdSchema.parse(row.catalog_template_id);
          return { state: "published", data: { slug, content: personal.data, catalogTemplateId, platformBrandingEnabled: featureValue(entitlements, "remove_branding") !== true } };
        }
        const parsed = parseWebsiteTemplateContent(row.content_snapshot);
        if (!parsed || parsed.content.slug !== slug) throw new Error("Published website snapshot is invalid or does not match its slug.");
        const entitlements = await resolveWebsiteEntitlements(row.owner_id,row.website_id,client);
        const customerReviewsEnabled = featureValue(entitlements, "customer_reviews") === true;
        const content = parsed.content as unknown as Record<string, unknown>;
        // Published v3 snapshots normally contain only published relational
        // products. Filter again at the public boundary so older or malformed
        // snapshots cannot serialize draft product details into SSR payloads.
        const publicProducts = content.templateVersion === "3" && content.productCatalog && typeof content.productCatalog === "object"
          ? {
              ...content,
              productCatalog: {
                ...(content.productCatalog as Record<string, unknown>),
                products: Array.isArray((content.productCatalog as { products?: unknown }).products)
                  ? ((content.productCatalog as { products: Array<{ publicationStatus?: unknown }> }).products).filter((product) => product.publicationStatus === "published")
                  : [],
              },
            }
          : content;
        const publicContent = customerReviewsEnabled ? publicProducts : publicProducts.templateVersion === "3" && publicProducts.customerReviews && typeof publicProducts.customerReviews === "object"
          ? { ...publicProducts, customerReviews: { ...(publicProducts.customerReviews as Record<string, unknown>), items: [] } }
          : publicProducts;
        const generatedDesignConfig = row.generated_design_config == null ? undefined : GeneratedTemplateDesignConfigSchema.parse(row.generated_design_config);
        return { state: "published", data: { ...publicContent, catalogTemplateId: row.catalog_template_id ?? null, ...(generatedDesignConfig ? { generatedDesignConfig } : {}), platformBrandingEnabled: featureValue(entitlements, "remove_branding") !== true } };
      } catch (error) {
        discard = error instanceof Error ? error : new Error("Public website lookup failed.", { cause: error });
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };
}

/** Lists only active, unexpired websites with a valid published snapshot for the public sitemap. */
export async function listPublishedWebsitePaths(getPool: GetPool = getApiDatabasePool): Promise<string[]> {
  const client = await getPool().connect();
  let discard: Error | undefined;
  try {
    const result = await client.query(`SELECT site.slug,version.content_snapshot,version.catalog_template_id
      FROM public.websites site JOIN public.website_versions version
        ON version.website_id=site.id AND version.id=site.published_version_id
      JOIN public.website_memberships owner ON owner.website_id=site.id AND owner.role='owner'
      JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=owner.user_id
      WHERE site.status='active' AND (site.expires_at IS NULL OR site.expires_at>transaction_timestamp())
        AND ${PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL}
      ORDER BY site.slug`);
    const paths: string[] = [];
    for (const row of result.rows as Array<{slug:string;content_snapshot:unknown;catalog_template_id:string|null}>) {
      const shared = SharedWebsiteContentV1Schema.safeParse(row.content_snapshot);
      const personal = PersonalWebsiteContentV1Schema.safeParse(row.content_snapshot);
      if (shared.success || personal.success) {
        if (shared.success && row.catalog_template_id !== "restaurant-heritage" && row.catalog_template_id !== "restaurant-modern") continue;
        if (personal.success && !PersonalBuiltInTemplateIdSchema.safeParse(row.catalog_template_id).success) continue;
        const content = shared.success ? shared.data : personal.data!;
        paths.push(`/site/${row.slug}`);
        for (const page of content.pages) if (page.path !== "/" && page.path.startsWith("/") && !page.path.includes("..")) paths.push(`/site/${row.slug}${page.path}`);
        for (const category of content.modules.menu?.categories ?? []) for (const item of category.items) paths.push(`/site/${row.slug}/menu/${encodeURIComponent(category.id)}/${encodeURIComponent(item.id)}`);
        continue;
      }
      const parsed = parseWebsiteTemplateContent(row.content_snapshot);
      if (!parsed || parsed.content.slug !== row.slug) continue;
      const content = parsed.content as unknown as { slug:string; menu?:{categories:Array<{id:string;items:Array<{id:string}>}>}; pages?:Array<{slug:string;publiclyAccessible:boolean}>; productCatalog?:{products:Array<{slug:string;publicationStatus:string}>} };
      paths.push(`/site/${row.slug}`);
      if (content.menu) {
        paths.push(`/site/${row.slug}/menu`);
        for (const category of content.menu.categories) for (const item of category.items) paths.push(`/site/${row.slug}/menu/${encodeURIComponent(category.id)}/${encodeURIComponent(item.id)}`);
      }
      if (content.pages) for (const page of content.pages) {
        if (page.slug && page.publiclyAccessible) paths.push(`/site/${row.slug}/${page.slug}`);
      }
      if (content.productCatalog) {
        paths.push(`/site/${row.slug}/products`);
        for (const product of content.productCatalog.products) if (product.publicationStatus === "published") paths.push(`/site/${row.slug}/products/${product.slug}`);
      }
    }
    return paths;
  } catch (error) {
    discard = error instanceof Error ? error : new Error("Public sitemap lookup failed.", {cause:error});
    throw error;
  } finally { client.release(discard); }
}
