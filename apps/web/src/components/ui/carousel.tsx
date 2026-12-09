import { createContext, useContext, useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

type CarouselContextValue = { viewportRef: RefObject<HTMLDivElement | null>; canScrollPrev: boolean; canScrollNext: boolean; scrollByPage: (direction: 1 | -1) => void };
const CarouselContext = createContext<CarouselContextValue | null>(null);

function useCarousel() {
  const context = useContext(CarouselContext);
  if (!context) throw new Error("Carousel controls must be used inside Carousel.");
  return context;
}

export function Carousel({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState({ canScrollPrev: false, canScrollNext: false });
  const update = () => {
    const element = viewportRef.current;
    if (!element) return;
    setState({ canScrollPrev: element.scrollLeft > 1, canScrollNext: element.scrollLeft + element.clientWidth < element.scrollWidth - 1 });
  };
  useEffect(() => {
    update();
    const element = viewportRef.current;
    if (!element) return;
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => { element.removeEventListener("scroll", update); observer.disconnect(); };
  }, []);
  const scrollByPage = (direction: 1 | -1) => viewportRef.current?.scrollBy({ left: direction * (viewportRef.current.clientWidth * 0.86), behavior: "smooth" });
  return <CarouselContext.Provider value={{ viewportRef, ...state, scrollByPage }}><div className={`relative ${className}`} role="region" aria-roledescription="carousel" {...props}>{children}</div></CarouselContext.Provider>;
}

export function CarouselContent({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  const { viewportRef } = useCarousel();
  return <div ref={viewportRef} tabIndex={0} onKeyDown={(event) => { if (event.key === "ArrowLeft") { event.preventDefault(); viewportRef.current?.scrollBy({ left: -viewportRef.current.clientWidth * 0.86, behavior: "smooth" }); } if (event.key === "ArrowRight") { event.preventDefault(); viewportRef.current?.scrollBy({ left: viewportRef.current.clientWidth * 0.86, behavior: "smooth" }); } }} className="overflow-x-auto scroll-smooth snap-x snap-mandatory overscroll-x-contain scrollbar-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" {...props}><div className={`flex ${className}`}>{children}</div></div>;
}

export function CarouselItem({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return <div role="group" aria-roledescription="slide" className={`min-w-0 shrink-0 grow-0 basis-[86%] snap-start pr-3 sm:basis-1/2 lg:basis-1/3 ${className}`} {...props}>{children}</div>;
}

export function CarouselPrevious({ className = "", ...props }: HTMLAttributes<HTMLButtonElement>) {
  const { canScrollPrev, scrollByPage } = useCarousel();
  return <button type="button" aria-label="Previous gallery image" disabled={!canScrollPrev} onClick={() => scrollByPage(-1)} className={`absolute left-2 top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-black/55 text-white shadow-sm transition hover:bg-black/75 disabled:pointer-events-none disabled:opacity-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${className}`} {...props}><ChevronLeft size={18} aria-hidden="true" /></button>;
}

export function CarouselNext({ className = "", ...props }: HTMLAttributes<HTMLButtonElement>) {
  const { canScrollNext, scrollByPage } = useCarousel();
  return <button type="button" aria-label="Next gallery image" disabled={!canScrollNext} onClick={() => scrollByPage(1)} className={`absolute right-2 top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-black/55 text-white shadow-sm transition hover:bg-black/75 disabled:pointer-events-none disabled:opacity-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${className}`} {...props}><ChevronRight size={18} aria-hidden="true" /></button>;
}
