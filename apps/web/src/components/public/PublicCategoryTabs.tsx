import { useRef, type HTMLAttributes, type KeyboardEvent } from "react";

export const PUBLIC_TEMPLATE_CATEGORIES = [
  { value: "all", label: "All" },
  { value: "restaurant", label: "Restaurant" },
  { value: "cafe-bakery", label: "Cafe & Bakery" },
  { value: "personal", label: "Personal" },
  { value: "furniture-interior", label: "Furniture & Interior" },
  { value: "business-services", label: "Business & Services" },
] as const;

export type PublicTemplateCategory = (typeof PUBLIC_TEMPLATE_CATEGORIES)[number]["value"];

export interface PublicCategoryTabsProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: PublicTemplateCategory;
  onValueChange: (category: PublicTemplateCategory) => void;
  ariaLabel?: string;
}

export function PublicCategoryTabs({
  value,
  onValueChange,
  ariaLabel = "Template categories",
  className = "",
  ...props
}: PublicCategoryTabsProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % PUBLIC_TEMPLATE_CATEGORIES.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + PUBLIC_TEMPLATE_CATEGORIES.length) % PUBLIC_TEMPLATE_CATEGORIES.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = PUBLIC_TEMPLATE_CATEGORIES.length - 1;
    if (nextIndex === undefined) return;

    event.preventDefault();
    onValueChange(PUBLIC_TEMPLATE_CATEGORIES[nextIndex]!.value);
    buttonRefs.current[nextIndex]?.focus();
    buttonRefs.current[nextIndex]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <div
      aria-label={ariaLabel}
      className={`flex min-w-0 gap-2 overflow-x-auto overscroll-x-contain py-1 scrollbar-none sm:flex-wrap sm:overflow-visible ${className}`}
      role="group"
      {...props}
    >
      {PUBLIC_TEMPLATE_CATEGORIES.map((category, index) => {
        const selected = value === category.value;
        return (
          <button
            aria-pressed={selected}
            className={`min-h-10 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)] ${selected
              ? "border-[var(--public-primary)] bg-[var(--public-primary)] text-primary-foreground"
              : "border-[var(--public-border)] bg-[var(--public-surface)] text-[var(--public-muted-text)] hover:border-[var(--public-primary)] hover:text-[var(--public-primary)]"}`}
            key={category.value}
            onClick={() => onValueChange(category.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            ref={(element) => { buttonRefs.current[index] = element; }}
            type="button"
          >
            {category.label}
          </button>
        );
      })}
    </div>
  );
}
