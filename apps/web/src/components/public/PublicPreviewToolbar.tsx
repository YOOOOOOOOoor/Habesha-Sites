import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { PublicCard } from "./PublicCard";
import { PublicButton } from "./PublicButton";
import { PublicPaletteSelector, type PublicPaletteOption } from "./PublicPaletteSelector";
import { PublicTemplateSwitcher, type PublicTemplateOption } from "./PublicTemplateSwitcher";

export type PublicPreviewAction =
  | { href: string; onClick?: never; label?: string }
  | { href?: never; onClick: () => void; label?: string };

export interface PublicPreviewToolbarProps {
  backToTemplates: PublicPreviewAction;
  paletteOptions: readonly PublicPaletteOption[];
  selectedPaletteId: string;
  onPaletteChange: (paletteId: string) => void;
  templates: readonly PublicTemplateOption[];
  selectedTemplateId: string;
  onTemplateChange: (templateId: string) => void;
  getThisTemplate: PublicPreviewAction;
  className?: string;
  children?: ReactNode;
}

function PreviewActionControl({ action, children, variant }: { action: PublicPreviewAction; children: ReactNode; variant: "ghost" | "primary" }) {
  const className = variant === "primary"
    ? "inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-[var(--public-primary)] px-4 text-sm font-semibold text-primary-foreground transition hover:bg-[var(--public-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)]"
    : "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium text-[var(--public-text)] transition hover:bg-[var(--public-secondary-surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)]";

  if ("href" in action && action.href) {
    return <a className={className} href={action.href}>{children}</a>;
  }
  return <PublicButton className={variant === "primary" ? "min-h-10 px-4 text-sm" : "min-h-10 px-3 text-sm"} leadingIcon={variant === "ghost" ? <ArrowLeft aria-hidden="true" size={16} /> : undefined} onClick={action.onClick} size="sm" variant={variant}>{children}</PublicButton>;
}

/** A sticky, in-flow toolbar so preview controls remain handy without covering site content. */
export function PublicPreviewToolbar({
  backToTemplates,
  paletteOptions,
  selectedPaletteId,
  onPaletteChange,
  templates,
  selectedTemplateId,
  onTemplateChange,
  getThisTemplate,
  className = "",
  children,
}: PublicPreviewToolbarProps) {
  return (
    <PublicCard className={`sticky top-3 z-40 mx-auto w-[calc(100%-1.5rem)] max-w-6xl p-3 sm:p-4 ${className}`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <PreviewActionControl action={backToTemplates} variant="ghost">
          {backToTemplates.label ?? "Back to templates"}
        </PreviewActionControl>
        <PreviewActionControl action={getThisTemplate} variant="primary">
          {getThisTemplate.label ?? "Get This Template"}
        </PreviewActionControl>
      </div>
      <div className="mt-3 grid min-w-0 gap-3 border-t border-[var(--public-border)] pt-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.7fr)] sm:items-center">
        <div className="min-w-0 overflow-x-auto py-1">
          <PublicPaletteSelector onValueChange={onPaletteChange} options={paletteOptions} value={selectedPaletteId} />
        </div>
        <PublicTemplateSwitcher className="w-full" onValueChange={onTemplateChange} options={templates} value={selectedTemplateId} />
      </div>
      {children}
    </PublicCard>
  );
}
