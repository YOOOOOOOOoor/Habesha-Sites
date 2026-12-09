import { createContext, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PublicBadge } from "./PublicBadge";
import { PublicButton } from "./PublicButton";

type CarouselState = { canScrollPrev: boolean; canScrollNext: boolean; position: number; total: number };
type PublicCarouselContextValue = CarouselState & {
  viewportRef: RefObject<HTMLDivElement | null>;
  scrollPage: (direction: -1 | 1) => void;
};

const PublicCarouselContext = createContext<PublicCarouselContextValue | null>(null);

function usePublicCarousel() {
  const context = useContext(PublicCarouselContext);
  if (!context) throw new Error("Public carousel controls must be rendered inside PublicCarousel.");
  return context;
}

export interface PublicCarouselProps extends HTMLAttributes<HTMLDivElement> {
  label: string;
  showIndicator?: boolean;
}

export function PublicCarousel({ children, label, showIndicator = false, className = "", ...props }: PublicCarouselProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<CarouselState>({ canScrollPrev: false, canScrollNext: false, position: 0, total: 0 });

  useEffect(() => {
    const root = rootRef.current;
    const viewport = root?.querySelector<HTMLDivElement>("[data-public-carousel-viewport]");
    const track = root?.querySelector<HTMLDivElement>("[data-public-carousel-track]");
    if (!root || !viewport || !track) return;
    viewportRef.current = viewport;

    const update = () => {
      const items = Array.from(track.querySelectorAll<HTMLElement>("[data-public-carousel-item]"));
      const viewCenter = viewport.scrollLeft + viewport.clientWidth / 2;
      let closestIndex = 0;
      let closestDistance = Number.POSITIVE_INFINITY;
      items.forEach((item, index) => {
        const itemCenter = item.getBoundingClientRect().left - viewport.getBoundingClientRect().left
          + viewport.scrollLeft + item.clientWidth / 2;
        const distance = Math.abs(itemCenter - viewCenter);
        if (distance < closestDistance) { closestDistance = distance; closestIndex = index; }
      });

      const nextState = {
        canScrollPrev: viewport.scrollLeft > 2,
        canScrollNext: viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 2,
        position: items.length ? closestIndex + 1 : 0,
        total: items.length,
      };
      setState((current) => current.canScrollPrev === nextState.canScrollPrev
        && current.canScrollNext === nextState.canScrollNext
        && current.position === nextState.position
        && current.total === nextState.total ? current : nextState);
    };

    update();
    viewport.addEventListener("scroll", update, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(update);
      observer.observe(viewport);
      observer.observe(track);
      track.querySelectorAll<HTMLElement>("[data-public-carousel-item]").forEach((item) => observer.observe(item));
      return () => { viewport.removeEventListener("scroll", update); observer.disconnect(); viewportRef.current = null; };
    }
    window.addEventListener("resize", update, { passive: true });
    return () => {
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      viewportRef.current = null;
    };
  }, [children]);

  const scrollPage = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const reduceMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewport.scrollBy({ left: direction * viewport.clientWidth * 0.82, behavior: reduceMotion ? "auto" : "smooth" });
  };

  return (
    <PublicCarouselContext.Provider value={{ viewportRef, ...state, scrollPage }}>
      <div aria-label={label} className={`relative min-w-0 ${className}`} ref={rootRef} role="region" aria-roledescription="carousel" {...props}>
        {children}
        {showIndicator && <PublicCarouselIndicator className="mt-4" />}
      </div>
    </PublicCarouselContext.Provider>
  );
}

export interface PublicCarouselContentProps extends HTMLAttributes<HTMLDivElement> {
  trackClassName?: string;
}

export function PublicCarouselContent({ children, className = "", trackClassName = "", onKeyDown, ...props }: PublicCarouselContentProps) {
  const { viewportRef, scrollPage } = usePublicCarousel();
  return (
    <div
      aria-label="Carousel items"
      className={`public-carousel-viewport min-w-0 overflow-x-auto overscroll-x-contain scroll-smooth snap-x snap-mandatory scrollbar-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)] ${className}`}
      data-public-carousel-viewport=""
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || event.target !== event.currentTarget) return;
        if (event.key === "ArrowLeft") { event.preventDefault(); scrollPage(-1); }
        if (event.key === "ArrowRight") { event.preventDefault(); scrollPage(1); }
      }}
      ref={viewportRef}
      role="group"
      tabIndex={0}
      {...props}
    >
        <div className={`public-carousel-track flex w-full ${trackClassName}`} data-public-carousel-track="">
        {children}
      </div>
    </div>
  );
}

export interface PublicCarouselItemProps extends HTMLAttributes<HTMLDivElement> {
  widthClassName?: string;
}

export function PublicCarouselItem({ children, widthClassName = "basis-[88%] sm:basis-1/2 lg:basis-1/3", className = "", ...props }: PublicCarouselItemProps) {
  return (
    <div
      className={`min-w-0 shrink-0 snap-start pr-3 last:pr-0 ${widthClassName} ${className}`}
      data-public-carousel-item=""
      role="group"
      aria-roledescription="slide"
      {...props}
    >
      {children}
    </div>
  );
}

export interface PublicCarouselArrowProps extends ButtonHTMLAttributes<HTMLButtonElement> {}

export function PublicCarouselPrevious({ className = "", "aria-label": ariaLabel = "Previous items", ...props }: PublicCarouselArrowProps) {
  const { canScrollPrev, scrollPage } = usePublicCarousel();
  return <PublicButton {...props} aria-label={ariaLabel} className={`shrink-0 ${className}`} disabled={!canScrollPrev} leadingIcon={<ChevronLeft size={17} />} onClick={() => scrollPage(-1)} size="sm" variant="outline">Previous</PublicButton>;
}

export function PublicCarouselNext({ className = "", "aria-label": ariaLabel = "Next items", ...props }: PublicCarouselArrowProps) {
  const { canScrollNext, scrollPage } = usePublicCarousel();
  return <PublicButton {...props} aria-label={ariaLabel} className={`shrink-0 ${className}`} disabled={!canScrollNext} onClick={() => scrollPage(1)} size="sm" trailingIcon={<ChevronRight size={17} />} variant="outline">Next</PublicButton>;
}

export function PublicCarouselIndicator({ className = "", ...props }: HTMLAttributes<HTMLSpanElement>) {
  const { position, total } = usePublicCarousel();
  if (!total) return null;
  return <PublicBadge aria-live="polite" className={className} tone="neutral" {...props}>{position} of {total}</PublicBadge>;
}
