import { useEffect, useState } from "react";
import "@/styles/backToTop.css";

export function BackToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const updateVisibility = () => setVisible(window.scrollY > 420);
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  const scrollToTop = () => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pageScroller = document.scrollingElement ?? document.documentElement;
    const forceTop = () => {
      pageScroller.scrollTop = 0;
      document.body.scrollTop = 0;
      window.scrollTo(0, 0);
    };
    if (reducedMotion) {
      forceTop();
      return;
    }

    pageScroller.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    const settleAtTop = () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener("scrollend", settleAtTop);
      if (window.scrollY !== 0 || pageScroller.scrollTop !== 0) forceTop();
    };
    const fallbackTimer = window.setTimeout(settleAtTop, 1400);
    window.addEventListener("scrollend", settleAtTop, { once: true });
  };

  return <button
    aria-hidden={!visible}
    aria-label="Back to top"
    className={`public-back-to-top${visible ? " public-back-to-top--visible" : ""}`}
    onClick={scrollToTop}
    tabIndex={visible ? 0 : -1}
    type="button"
  ><span aria-hidden="true">↑</span> Top</button>;
}
