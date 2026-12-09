import { PreviewCard } from "@base-ui/react/preview-card";
import type { ReactElement, ReactNode } from "react";

export function HoverCard({ children }: { children: ReactNode }) {
  return <PreviewCard.Root>{children}</PreviewCard.Root>;
}

export function HoverCardTrigger({ render, delay = 10, closeDelay = 100 }: {
  render: ReactElement;
  delay?: number;
  closeDelay?: number;
}) {
  return <PreviewCard.Trigger closeDelay={closeDelay} delay={delay} render={render}/>;
}

export function HoverCardContent({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <PreviewCard.Portal>
    <PreviewCard.Positioner side="top" sideOffset={8}>
      <PreviewCard.Popup className={`z-50 max-w-64 rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground shadow-lg ${className}`.trim()}>
        {children}
      </PreviewCard.Popup>
    </PreviewCard.Positioner>
  </PreviewCard.Portal>;
}
