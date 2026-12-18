import type { ComponentType, ReactNode } from "react";
import { CafeWebsiteAnyContentSchema, GeneratedTemplateDesignConfigSchema, PersonalWebsiteContentV1Schema, type CatalogTemplate, type GeneratedTemplateDesignConfig, type PersonalWebsiteContentV1, type SharedMediaReference } from "@habesha/contracts";
import { CafeWebsiteTemplate } from "./cafe/CafeWebsiteTemplate";
import { EcommerceBrutalistRenderer } from "./ecommerce/EcommerceBrutalistRenderer";
import { LuxuryRestaurantRenderer } from "./restaurant/LuxuryRestaurantRenderer";
import { ContemporaryRestaurantRenderer } from "./restaurant/ContemporaryRestaurantRenderer";
import { ButterCrumbRenderer } from "./cafe/ButterCrumbRenderer";
import { UrbanCafeRenderer } from "./cafe/UrbanCafeRenderer";
import { HeritageCafeRenderer } from "./cafe/HeritageCafeRenderer";
import { PersonalPortfolioRenderer } from "./personal/PersonalPortfolioRenderer";
import { PersonalBrandRenderer } from "./personal/PersonalBrandRenderer";
import type { PortfolioProjectSelection } from "./personal/portfolioProjectRoutes";

function PersonalRendererAdapter({ context, renderer }: { context: PublicRendererContext; renderer: typeof PersonalPortfolioRenderer }) {
  if (!PersonalWebsiteContentV1Schema.safeParse(context.content).success) return <UnavailableTemplateRenderer context={context} />;
  const Renderer = renderer;
  return <Renderer context={context}/>;
}
function PortfolioRenderer({ context }: { context: PublicRendererContext }) { return <PersonalRendererAdapter context={context} renderer={PersonalPortfolioRenderer}/>; }
function BrandRenderer({ context }: { context: PublicRendererContext }) { return <PersonalRendererAdapter context={context} renderer={PersonalBrandRenderer}/>; }

export interface PublicRendererContext {
  template: CatalogTemplate;
  content: unknown;
  personalPage?: PersonalWebsiteContentV1["pages"][number];
  /** The Portfolio's project detail page (`/projects/<id>`); set only for the personal-portfolio renderer. */
  personalProject?: PortfolioProjectSelection;
  designConfiguration: unknown;
  mode: "preview" | "published";
  media: {
    basePath?: string;
    resolve(source: string | SharedMediaReference): string;
  };
  navigation: {
    path: string;
    state?: unknown;
    navigate(path: string, state?: unknown): void;
  };
  actions: {
    platformBrandingEnabled?: boolean;
    publicReviews?: ReactNode;
  };
}

export type PublicRendererComponent = ComponentType<{ context: PublicRendererContext }>;

function CafeRendererAdapter({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteAnyContentSchema.safeParse(context.content);
  if (!parsed.success) return <UnavailableTemplateRenderer context={context} />;
  const generatedDesignConfig = isGeneratedDesign(context.designConfiguration)
    ? context.designConfiguration
    : undefined;
  return <CafeWebsiteTemplate
    content={parsed.data}
    generatedDesignConfig={generatedDesignConfig}
    platformBrandingEnabled={context.actions.platformBrandingEnabled}
    publicReviews={context.actions.publicReviews}
    mediaBasePath={context.media.basePath}
    routePath={context.navigation.path}
    onNavigate={context.navigation.navigate}
  />;
}

function isGeneratedDesign(value: unknown): value is GeneratedTemplateDesignConfig {
  return GeneratedTemplateDesignConfigSchema.safeParse(value).success;
}

export function UnavailableTemplateRenderer({ context }: { context: PublicRendererContext }) {
  return <main className="mx-auto grid min-h-[60vh] max-w-3xl place-items-center px-6 py-20 text-center" data-template-renderer="unavailable">
    <div>
      <p className="mb-2 text-sm font-medium text-muted-foreground">Template preview unavailable</p>
      <h1 className="text-2xl font-semibold">{context.template.displayName}</h1>
      <p className="mt-3 text-sm text-muted-foreground">This template is not available for display yet.</p>
    </div>
  </main>;
}

function DevelopmentTemplatePlaceholder({ context }: { context: PublicRendererContext }) {
  return <main className="mx-auto grid min-h-[60vh] max-w-3xl place-items-center px-6 py-20 text-center" data-template-placeholder={context.template.id}>
    <div>
      <p className="mb-2 text-sm font-medium text-muted-foreground">Template in development</p>
      <h1 className="text-3xl font-semibold">{context.template.displayName}</h1>
      <p className="mt-3 text-sm text-muted-foreground">The public design for this template has not been implemented yet.</p>
    </div>
  </main>;
}

/** Explicit application-controlled renderer allowlist. Never resolve components from stored strings. */
export const publicRendererRegistry: Readonly<Record<string, PublicRendererComponent>> = {
  "ecommerce-brutalist": EcommerceBrutalistRenderer,
  "cafe-legacy": CafeRendererAdapter,
  "butter-crumb": ButterCrumbRenderer,
  "cafe-urban": UrbanCafeRenderer,
  "cafe-heritage": HeritageCafeRenderer,
  "restaurant-heritage": LuxuryRestaurantRenderer,
  "restaurant-modern": ContemporaryRestaurantRenderer,
  "personal-portfolio": PortfolioRenderer,
  "personal-brand": BrandRenderer,
  "interior-studio": DevelopmentTemplatePlaceholder,
  "furniture-atelier": DevelopmentTemplatePlaceholder,
  "professional-services": DevelopmentTemplatePlaceholder,
  "business-consulting": DevelopmentTemplatePlaceholder,
};

export function resolvePublicRenderer(rendererKey: string): PublicRendererComponent {
  return publicRendererRegistry[rendererKey] ?? UnavailableTemplateRenderer;
}

/** True only when the catalog key resolves to an implemented renderer, not a development or unavailable placeholder. */
export function hasPublicTemplatePreview(rendererKey: string): boolean {
  const renderer = publicRendererRegistry[rendererKey];
  return Boolean(renderer) && renderer !== DevelopmentTemplatePlaceholder && renderer !== UnavailableTemplateRenderer;
}

export const approvedPublicRendererKeys = Object.freeze(Object.keys(publicRendererRegistry));
