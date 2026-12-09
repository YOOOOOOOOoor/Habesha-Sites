import type { HTMLAttributes } from "react";
import { PublicCard } from "./PublicCard";

type PublicSkeletonProps = HTMLAttributes<HTMLDivElement>;
type PublicTextSkeletonProps = PublicSkeletonProps & { lines?: number };

function SkeletonBlock({ className = "", ...props }: PublicSkeletonProps) {
  return <div className={`animate-pulse rounded-md bg-[var(--public-secondary-surface)] motion-reduce:animate-none ${className}`} {...props} />;
}

export function PublicTextSkeleton({ lines = 3, className = "", ...props }: PublicTextSkeletonProps) {
  return (
    <div aria-hidden="true" className={`grid gap-3 ${className}`} {...props}>
      {Array.from({ length: Math.max(0, lines) }, (_, index) => (
        <SkeletonBlock className={`h-4 ${index === lines - 1 ? "w-2/3" : index % 2 === 1 ? "w-[88%]" : "w-full"}`} key={index} />
      ))}
    </div>
  );
}

export function PublicCardSkeleton({ className = "", ...props }: PublicSkeletonProps) {
  return (
    <PublicCard aria-hidden="true" className={`p-5 sm:p-6 ${className}`} {...props}>
      <div className="grid gap-4">
        <SkeletonBlock className="h-5 w-2/5" />
        <SkeletonBlock className="h-4 w-full" />
        <SkeletonBlock className="h-4 w-4/5" />
        <SkeletonBlock className="mt-2 h-10 w-32 rounded-xl" />
      </div>
    </PublicCard>
  );
}

export function PublicTemplateCardSkeleton({ className = "", ...props }: PublicSkeletonProps) {
  return (
    <PublicCard
      aria-hidden="true"
      className={className}
      media={<SkeletonBlock className="aspect-[16/10] rounded-none" />}
      mediaClassName="bg-[var(--public-secondary-surface)]"
      variant="template"
      {...props}
    >
      <div className="grid gap-4 p-5 sm:p-6">
        <SkeletonBlock className="h-3 w-1/3" />
        <SkeletonBlock className="h-6 w-3/5" />
        <PublicTextSkeleton />
        <SkeletonBlock className="h-10 w-28 rounded-full" />
      </div>
    </PublicCard>
  );
}
