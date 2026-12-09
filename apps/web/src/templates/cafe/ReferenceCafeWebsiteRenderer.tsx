import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Mail,
  MapPin,
  Menu as MenuIcon,
  Phone,
  X,
} from 'lucide-react';
import type { CafeWebsiteData, MediaAsset, PreviewRoute } from "./referenceModel";
import { parseMenuItemRouteKey } from "@habesha/contracts";
import { TYPOGRAPHY_OPTIONS, formatPrice, isColorDark, resolveMediaAsset } from "./referenceModel";
import { ReferenceSafeImage as SafeImage } from "./ReferenceSafeImage";
import { PublicLocationMap } from "./PublicLocationMap";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { RatingSummary, usePublicRatingSummaryState } from "@/features/customer/PublicRatingSummaries";
import { filterCafeMenuItems, type MenuRatingFilter } from "./menuRatingFilter";
import { usePublicPlatformBranding } from "./platformBranding";
import type { GeneratedTemplateDesignConfig } from "@habesha/contracts";

interface CafeWebsiteRendererProps {
  siteData: CafeWebsiteData;
  mediaAssets: MediaAsset[];
  route: PreviewRoute;
  onRouteChange: (route: PreviewRoute) => void;
  isCompactViewport: boolean;
  isTabletViewport?: boolean;
  previewWindow?: Window;
  design?: string;
  fullPage?: boolean;
  publicReviews?: React.ReactNode;
  previewReviews?: React.ReactNode;
  generatedMobileNavigation?: "drawer" | "stacked";
  generatedMenu?: GeneratedTemplateDesignConfig["menu"];
  generatedPalette?: GeneratedTemplateDesignConfig["palette"];
}

export function CafeWebsiteRenderer({
  siteData,
  mediaAssets,
  route,
  onRouteChange,
  isCompactViewport,
  isTabletViewport = false,
  previewWindow,
  design = "modern-editorial",
  fullPage = false,
  publicReviews,
  previewReviews,
  generatedMobileNavigation,
  generatedMenu,
  generatedPalette,
}: CafeWebsiteRendererProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(generatedMobileNavigation === "stacked");
  useEffect(() => setMobileMenuOpen(generatedMobileNavigation === "stacked"), [generatedMobileNavigation]);
  const [menuSearch, setMenuSearch] = useState("");
  const [menuCategoryId, setMenuCategoryId] = useState(route.page === "menu" ? route.categoryId ?? "" : "");
  const [minimumPrice, setMinimumPrice] = useState("");
  const [maximumPrice, setMaximumPrice] = useState("");
  const [minimumRating, setMinimumRating] = useState<MenuRatingFilter>("");
  const ratingState = usePublicRatingSummaryState();
  const platformBrandingEnabled = usePublicPlatformBranding();
  const [menuPage, setMenuPage] = useState(1);
  const [activeNavigation, setActiveNavigation] = useState<"home" | "menu" | "featured" | "about" | "gallery" | "contact">("home");
  const activeNavigationRef = useRef(activeNavigation);
  const navigationEpoch = useRef(0);
  const programmaticScroll = useRef<{ epoch: number; destination: "home" | "featured" | "about" | "gallery" | "contact" } | null>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });
  const navRef = useRef<HTMLElement>(null);

  const featuredRef = useRef<HTMLElement>(null);
  const aboutRef = useRef<HTMLElement>(null);
  const galleryRef = useRef<HTMLElement>(null);
  const contactRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    setMenuCategoryId(route.page === "menu" ? route.categoryId ?? "" : "");
    setMenuPage(1);
  }, [route.page, route.page === "menu" ? route.categoryId : undefined]);

  const updateIndicator = () => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>(`[data-nav="${activeNavigation}"]`);
    if (nav && active) setIndicator({ left: active.offsetLeft, width: active.offsetWidth });
  };
  useEffect(() => {
    updateIndicator();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateIndicator);
    if (navRef.current) observer?.observe(navRef.current);
    return () => observer?.disconnect();
  }, [activeNavigation, isCompactViewport]);

  useLayoutEffect(() => {
    const scrollWindow = previewWindow ?? window;
    const scrollDocument = scrollWindow.document;
    const epoch = ++navigationEpoch.current;
    setMobileMenuOpen(false);
    const setActive = (next: typeof activeNavigation) => {
      activeNavigationRef.current = next;
      setActiveNavigation(next);
    };
    const reduceMotion = scrollWindow.matchMedia('(prefers-reduced-motion: reduce)').matches || scrollDocument.querySelector('[data-disable-animations="true"]') !== null;
    const routeDestination = route.page === "home" ? route.anchor ?? "home" : "menu";
    setActive(routeDestination);

    const targets = [
      { key: "featured" as const, element: featuredRef.current },
      { key: "about" as const, element: aboutRef.current },
      { key: "gallery" as const, element: galleryRef.current },
      { key: "contact" as const, element: contactRef.current },
    ].filter((entry) => entry.element);
    let lastScrollY = scrollWindow.scrollY;
    let forceScrollRecompute = false;
    if (route.page === "home") {
      programmaticScroll.current = { epoch, destination: route.anchor ?? "home" };
      if (route.anchor) {
        const target = targets.find((entry) => entry.key === route.anchor)?.element;
        if (target) {
          const headerHeight = scrollDocument.querySelector("header")?.getBoundingClientRect().height ?? 0;
          const top = Math.max(0, target.getBoundingClientRect().top + scrollWindow.scrollY - headerHeight - 8);
          scrollWindow.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
        }
        else programmaticScroll.current = null;
      } else if (fullPage) {
        scrollWindow.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
      }
    } else {
      programmaticScroll.current = null;
      if (fullPage) scrollWindow.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    }

    const releaseProgrammaticScroll = () => {
      const lock = programmaticScroll.current;
      if (!lock || lock.epoch !== epoch) return false;
      if (lock.destination === "home" && scrollWindow.scrollY <= 12) {
        programmaticScroll.current = null;
        return true;
      }
      if (lock.destination !== "home") {
        const target = targets.find((entry) => entry.key === lock.destination)?.element;
        const top = target?.getBoundingClientRect().top;
        const atDocumentEnd = scrollWindow.scrollY + scrollWindow.innerHeight >= scrollDocument.documentElement.scrollHeight - 4;
        if ((top !== undefined && top >= -24 && top <= 112) || atDocumentEnd) {
          programmaticScroll.current = null;
          return true;
        }
      }
      return false;
    };

    const updateFromScroll = () => {
      if (navigationEpoch.current !== epoch || route.page !== "home") return;
      const lock = programmaticScroll.current;
      if (lock?.epoch === epoch && !releaseProgrammaticScroll()) {
        lastScrollY = scrollWindow.scrollY;
        return;
      }
      const y = scrollWindow.scrollY;
      let next: typeof activeNavigation = "home";
      const contact = targets.find((entry) => entry.key === "contact");
      if (y > 160 && contact && y + scrollWindow.innerHeight >= scrollDocument.documentElement.scrollHeight - 24) {
        next = "contact";
      } else if (y > 160) {
        const line = y + Math.max(scrollDocument.querySelector("header")?.getBoundingClientRect().height ?? 56, 56) + 72;
        const positions = targets.map((entry) => entry.element!.getBoundingClientRect().top + y);
        let index = targets.findIndex((entry) => entry.key === activeNavigationRef.current);
        if (index < 0) index = -1;
        const hysteresis = 28;
        const scrollingUp = y < lastScrollY;
        if (forceScrollRecompute || index < 0) {
          index = -1;
          while (index + 1 < targets.length && positions[index + 1]! <= line) index += 1;
          forceScrollRecompute = false;
        } else if (scrollingUp) {
          while (index >= 0 && positions[index]! >= line + hysteresis) index -= 1;
          while (index + 1 < targets.length && positions[index + 1]! <= line - hysteresis) index += 1;
        } else {
          while (index + 1 < targets.length && positions[index + 1]! <= line - hysteresis) index += 1;
          while (index >= 0 && positions[index]! >= line + hysteresis) index -= 1;
        }
        next = index < 0 ? "home" : targets[index]!.key;
      }
      lastScrollY = y;
      if (next !== activeNavigationRef.current) setActive(next);
    };
    const cancelRouteScroll = () => {
      if (programmaticScroll.current?.epoch === epoch) {
        programmaticScroll.current = null;
        forceScrollRecompute = true;
      }
    };
    scrollWindow.addEventListener("scroll", updateFromScroll, { passive: true });
    scrollWindow.addEventListener("wheel", cancelRouteScroll, { passive: true });
    scrollWindow.addEventListener("touchstart", cancelRouteScroll, { passive: true });
    scrollWindow.addEventListener("pointerdown", cancelRouteScroll, { passive: true });
    scrollWindow.addEventListener("keydown", cancelRouteScroll);
    return () => {
      if (navigationEpoch.current === epoch) navigationEpoch.current += 1;
      scrollWindow.removeEventListener("scroll", updateFromScroll);
      scrollWindow.removeEventListener("wheel", cancelRouteScroll);
      scrollWindow.removeEventListener("touchstart", cancelRouteScroll);
      scrollWindow.removeEventListener("pointerdown", cancelRouteScroll);
      scrollWindow.removeEventListener("keydown", cancelRouteScroll);
    };
  }, [route.page, route.page === "home" ? route.anchor : undefined, route.page === "menu" ? route.categoryId : route.page === "menu-item" ? route.itemSlug : undefined, fullPage, previewWindow]);

  const typo = useMemo(
    () =>
      TYPOGRAPHY_OPTIONS.find((t) => t.id === siteData.design.typographyId) ||
      TYPOGRAPHY_OPTIONS[0],
    [siteData.design.typographyId]
  );

  const {
    primaryColor,
    secondaryColor,
    backgroundColor,
    textColor,
    cornerStyle,
    heroLayout,
    headerStyle,
  } = siteData.design;

  const isDarkBg = isColorDark(backgroundColor);
  const surfaceBg = generatedPalette?.surface ?? (isDarkBg ? 'rgba(255,255,255,0.04)' : 'rgba(17,24,39,0.03)');
  const subtleBorder = generatedPalette?.border ?? (isDarkBg ? 'rgba(255,255,255,0.12)' : 'rgba(17,24,39,0.1)');
  const mutedText = generatedPalette?.mutedText ?? (isDarkBg ? 'rgba(243,239,234,0.72)' : 'rgba(28,27,24,0.68)');

  const radiusClass =
    cornerStyle === 'sharp'
      ? 'rounded-none'
      : cornerStyle === 'soft'
      ? 'rounded-2xl'
      : 'rounded-lg';

  const buttonRadiusClass =
    cornerStyle === 'sharp'
      ? 'rounded-none'
      : cornerStyle === 'soft'
      ? 'rounded-full'
      : 'rounded-lg';

  const heroImage = resolveMediaAsset(mediaAssets, siteData.hero.imageId);
  const aboutImage = resolveMediaAsset(mediaAssets, siteData.about.imageId);

  const featuredItems = siteData.menuItems.filter((item) => item.featured);
  const showFeaturedSection = siteData.sections.featured && siteData.featuredMenu.enabled && featuredItems.length > 0;
  const navigationSections = siteData.navigation ?? siteData.sections;

  const selectedMenuItem =
    route.page === 'menu-item'
      ? siteData.menuItems.find((item) => item.slug === route.itemSlug) ||
        siteData.menuItems[0]
      : undefined;

  const selectedItemCategory = selectedMenuItem
    ? siteData.menuCategories.find((c) => c.id === selectedMenuItem.categoryId)
    : undefined;
  const relatedItems = useMemo(() => {
    if (!selectedMenuItem) return [];
    const others = siteData.menuItems.filter((item) => item.id !== selectedMenuItem.id);
    return [
      ...others.filter((item) => item.categoryId === selectedMenuItem.categoryId),
      ...others.filter((item) => item.categoryId !== selectedMenuItem.categoryId),
    ].slice(0, 3);
  }, [siteData.menuItems, selectedMenuItem]);

  const filteredMenuItems = useMemo(() => {
    return filterCafeMenuItems(siteData.menuItems, { search: menuSearch, categoryId: menuCategoryId, minimumPrice, maximumPrice, rating: minimumRating }, (item) => {
      const routeIds = parseMenuItemRouteKey(item.slug);
      return routeIds ? ratingState.menuItems.get(`${routeIds[0]}/${routeIds[1]}`) : undefined;
    });
  }, [siteData.menuItems, menuSearch, menuCategoryId, minimumPrice, maximumPrice, minimumRating, ratingState.menuItems]);
  const menuPageCount = Math.ceil(filteredMenuItems.length / 7);
  const safeMenuPage = menuPageCount === 0 ? 0 : Math.min(menuPage, menuPageCount);
  const visibleMenuItems = safeMenuPage ? filteredMenuItems.slice((safeMenuPage - 1) * 7, safeMenuPage * 7) : [];
  const resetMenuFilter = <T,>(setter: React.Dispatch<React.SetStateAction<T>>) => (value: T) => { setter(value); setMenuPage(1); };
  const generatedMenuPresentation = generatedMenu?.presentation === "cards" ? "image-card" : generatedMenu?.presentation === "list" ? "minimal-list" : generatedMenu?.presentation;
  const visibleMenuGroups = siteData.menuCategories.map((category) => ({ category, items: visibleMenuItems.filter((item) => item.categoryId === category.id) })).filter((group) => group.items.length > 0);

  const navigateAnchor = (anchor?: 'featured' | 'about' | 'gallery' | 'contact') => {
    setMobileMenuOpen(false);
    onRouteChange({ page: 'home', anchor });
  };

  return (
    <div
      style={{
        backgroundColor,
        color: textColor,
        fontFamily: typo.bodyFont,
      }}
      className={`${fullPage ? 'min-h-screen flex flex-col' : ''} cafe-preview-design cafe-design--${design} transition-colors duration-150`}
    >
      {/* Public Café Top Navigation */}
      <header
        style={{ borderColor: subtleBorder, backgroundColor: isDarkBg ? 'rgba(22,21,19,.82)' : 'rgba(255,255,255,.78)' }}
        className={`cafe-preview-header cafe-preview-header--${design} sticky top-0 z-50 border-b px-6 md:px-10 py-3 backdrop-blur-xl`}
      >
        <div
          className={`max-w-6xl mx-auto flex items-center justify-between gap-6 ${
            headerStyle === 'centered' && !isCompactViewport ? 'flex-col gap-3' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => onRouteChange({ page: 'home' })}
            style={{ fontFamily: typo.displayFont, color: textColor }}
            className="text-lg font-semibold tracking-tight whitespace-nowrap shrink-0 text-left hover:opacity-80 transition-opacity"
          >
            {siteData.hero.businessName || 'Your Café Name'}
          </button>

          {!isCompactViewport ? (
            <nav ref={navRef} className="relative flex items-center gap-1 text-sm font-medium">
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 rounded-full transition-[left,width] duration-300 ease-out motion-reduce:transition-none" style={{ left: indicator.left, width: indicator.width, backgroundColor: isDarkBg ? 'rgba(255,255,255,.12)' : `${primaryColor}18` }} />
              <button data-nav="home"
                type="button"
                onClick={() => onRouteChange({ page: 'home' })}
                style={{
                  color: route.page === 'home' && !route.anchor ? primaryColor : textColor,
                }}
                className="relative z-10 rounded-full px-3 py-2 hover:opacity-75 transition-opacity whitespace-nowrap shrink-0"
              >
                Home
              </button>
              <button data-nav="menu"
                type="button"
                onClick={() => onRouteChange({ page: 'menu' })}
                style={{
                  color:
                    route.page === 'menu' || route.page === 'menu-item'
                      ? primaryColor
                      : textColor,
                }}
                className="relative z-10 rounded-full px-3 py-2 hover:opacity-75 transition-opacity whitespace-nowrap shrink-0"
              >
                Menu
              </button>
              {navigationSections.featured && showFeaturedSection && <button data-nav="featured"
                type="button"
                onClick={() => navigateAnchor('featured')}
                style={{ color: activeNavigation === "featured" ? primaryColor : textColor }}
                className="relative z-10 rounded-full px-3 py-2 hover:opacity-75 transition-opacity whitespace-nowrap shrink-0"
              >
                Featured
              </button>}
              {navigationSections.about && <button data-nav="about"
                type="button"
                onClick={() => navigateAnchor('about')}
                style={{ color: activeNavigation === "about" ? primaryColor : textColor }}
                className="relative z-10 rounded-full px-3 py-2 hover:opacity-75 transition-opacity whitespace-nowrap shrink-0"
              >
                About
              </button>}
              {navigationSections.gallery && <button data-nav="gallery"
                type="button"
                onClick={() => navigateAnchor('gallery')}
                style={{ color: activeNavigation === "gallery" ? primaryColor : textColor }}
                className="relative z-10 rounded-full px-3 py-2 hover:opacity-75 transition-opacity whitespace-nowrap shrink-0"
              >
                Gallery
              </button>}
              {navigationSections.contact && <button data-nav="contact"
                type="button"
                onClick={() => navigateAnchor('contact')}
                style={{ color: activeNavigation === "contact" ? primaryColor : textColor }}
                className="relative z-10 rounded-full px-3 py-2 hover:opacity-75 transition-opacity whitespace-nowrap shrink-0"
              >
                Contact
              </button>}
            </nav>
          ) : (
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle site navigation"
              className="p-2 rounded-lg"
              style={{ backgroundColor: surfaceBg }}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
            </button>
          )}

          {!isCompactViewport && headerStyle === 'left' && (
            <button
              type="button"
              onClick={() => onRouteChange({ page: 'menu' })}
              style={{
                backgroundColor: primaryColor,
                color: isColorDark(primaryColor) ? '#FFFFFF' : '#111827',
              }}
              className={`px-4 py-2 text-xs font-medium transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 ${buttonRadiusClass}`}
            >
              {siteData.hero.primaryButtonText || 'View Menu'}
            </button>
          )}
        </div>

        {isCompactViewport && mobileMenuOpen && (
          <div
            style={{ borderColor: subtleBorder }}
            className="mt-4 pt-3 border-t flex flex-col gap-2 text-sm font-medium"
          >
            <button type="button" onClick={() => navigateAnchor()} style={{ backgroundColor: activeNavigation === "home" ? surfaceBg : "transparent" }} className="rounded-lg py-2 px-3 text-left">
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onRouteChange({ page: 'menu' });
              }}
              style={{ backgroundColor: activeNavigation === "menu" ? surfaceBg : "transparent" }}
              className="rounded-lg py-2 px-3 text-left"
            >
              Menu
            </button>
            {navigationSections.featured && showFeaturedSection && <button type="button" onClick={() => navigateAnchor('featured')} style={{ backgroundColor: activeNavigation === "featured" ? surfaceBg : "transparent" }} className="rounded-lg py-2 px-3 text-left">
              Featured
            </button>}
            {navigationSections.about && <button type="button" onClick={() => navigateAnchor('about')} style={{ backgroundColor: activeNavigation === "about" ? surfaceBg : "transparent" }} className="rounded-lg py-2 px-3 text-left">
              About
            </button>}
            {navigationSections.gallery && <button type="button" onClick={() => navigateAnchor('gallery')} style={{ backgroundColor: activeNavigation === "gallery" ? surfaceBg : "transparent" }} className="rounded-lg py-2 px-3 text-left">
              Gallery
            </button>}
            {navigationSections.contact && <button type="button" onClick={() => navigateAnchor('contact')} style={{ backgroundColor: activeNavigation === "contact" ? surfaceBg : "transparent" }} className="rounded-lg py-2 px-3 text-left">
              Contact
            </button>}
          </div>
        )}
      </header>

      <div className={fullPage ? 'flex-1' : ''}>
        {/* ROUTE 1: HOME PAGE */}
        {route.page === 'home' && (
          <div>
            {siteData.sections.hero && <>
            {heroLayout === 'backdrop' && heroImage ? (
              <section className="relative min-h-[460px] flex items-end overflow-hidden">
                <SafeImage
                  src={heroImage.url}
                  alt={heroImage.alt}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/45 to-black/20" />
                <div className="relative z-10 w-full max-w-6xl mx-auto px-6 md:px-12 py-12 md:py-16 text-white space-y-4">
                  <div className="max-w-3xl space-y-4">
                    {siteData.hero.supportingInfo.enabled && siteData.hero.supportingInfo.text && (
                      <p className="text-xs font-medium tracking-wide text-white/85">
                        {siteData.hero.supportingInfo.text}
                      </p>
                    )}
                    <h1
                      style={{ fontFamily: typo.displayFont }}
                      className={`${
                        isCompactViewport ? 'text-3xl' : 'text-5xl'
                      } font-semibold leading-[1.12] tracking-tight text-balance`}
                    >
                      {siteData.hero.headline || 'Welcome to our café'}
                    </h1>
                    <p className="text-sm md:text-base text-white/85 leading-relaxed max-w-xl">
                      {siteData.hero.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => onRouteChange({ page: 'menu' })}
                        style={{
                          backgroundColor: primaryColor,
                          color: isColorDark(primaryColor) ? '#FFFFFF' : '#111827',
                        }}
                        className={`px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 whitespace-nowrap ${buttonRadiusClass}`}
                      >
                        {siteData.hero.primaryButtonText || 'Explore Menu'}
                      </button>
                      {siteData.hero.secondaryButton.enabled &&
                        siteData.hero.secondaryButton.text && (
                          <button
                            type="button"
                            onClick={() => navigateAnchor('contact')}
                            className={`px-5 py-2.5 text-sm font-medium border border-white/50 text-white hover:bg-white/10 transition-colors whitespace-nowrap ${buttonRadiusClass}`}
                          >
                            {siteData.hero.secondaryButton.text}
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <section className="px-6 md:px-12 py-12 md:py-16">
                <div
                  className={`max-w-6xl mx-auto grid gap-8 items-stretch ${
                    isCompactViewport ? 'grid-cols-1' : 'grid-cols-12'
                  }`}
                >
                  <div
                    className={`${
                      isCompactViewport ? '' : 'col-span-6'
                    } flex flex-col justify-center space-y-5`}
                  >
                    {siteData.hero.supportingInfo.enabled && siteData.hero.supportingInfo.text && (
                      <p style={{ color: secondaryColor }} className="text-xs font-medium tracking-wide">
                        {siteData.hero.supportingInfo.text}
                      </p>
                    )}
                    <h1
                      style={{ fontFamily: typo.displayFont }}
                      className={`${
                        isCompactViewport ? 'text-3xl' : 'text-[42px]'
                      } font-semibold leading-[1.12] tracking-tight text-balance`}
                    >
                      {siteData.hero.headline || 'Welcome to our café'}
                    </h1>
                    <p style={{ color: mutedText }} className="text-sm md:text-base leading-relaxed max-w-lg">
                      {siteData.hero.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => onRouteChange({ page: 'menu' })}
                        style={{
                          backgroundColor: primaryColor,
                          color: isColorDark(primaryColor) ? '#FFFFFF' : '#111827',
                        }}
                        className={`px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 whitespace-nowrap ${buttonRadiusClass}`}
                      >
                        {siteData.hero.primaryButtonText || 'Explore Menu'}
                      </button>
                      {siteData.hero.secondaryButton.enabled &&
                        siteData.hero.secondaryButton.text && (
                          <button
                            type="button"
                            onClick={() => navigateAnchor('contact')}
                            style={{ borderColor: subtleBorder }}
                            className={`px-5 py-2.5 text-sm font-medium border hover:opacity-80 transition-opacity whitespace-nowrap ${buttonRadiusClass}`}
                          >
                            {siteData.hero.secondaryButton.text}
                          </button>
                        )}
                    </div>
                  </div>
                  <div className={isCompactViewport ? '' : 'col-span-6'}>
                    <div
                      className={`w-full h-full min-h-[260px] md:min-h-[360px] overflow-hidden border ${radiusClass}`}
                      style={{ borderColor: subtleBorder }}
                    >
                      <SafeImage
                        src={heroImage?.url}
                        alt={heroImage?.alt || siteData.hero.businessName}
                        className="w-full h-full object-cover"
                        style={{ objectPosition: siteData.hero.imagePosition ?? "center" }}
                        fallbackLabel="Add a hero photo"
                      />
                    </div>
                  </div>
                </div>
              </section>
            )}

            </>}

            {/* Featured Menu Items Section */}
            {showFeaturedSection && (
              <section
                ref={featuredRef}
                id="featured-menu"
                style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }}
                className="border-t px-6 md:px-12 py-12 md:py-16"
              >
                <div className="max-w-6xl mx-auto">
                  <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                    <div className="space-y-1.5 max-w-xl">
                      <h2
                        style={{ fontFamily: typo.displayFont }}
                        className="text-2xl md:text-3xl font-semibold tracking-tight"
                      >
                        {siteData.featuredMenu.heading || 'House Favorites'}
                      </h2>
                      {siteData.featuredMenu.description && (
                        <p style={{ color: mutedText }} className="text-sm leading-relaxed">
                          {siteData.featuredMenu.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRouteChange({ page: 'menu' })}
                      style={{ color: primaryColor }}
                      className="text-sm font-medium underline underline-offset-4 hover:opacity-80 whitespace-nowrap"
                    >
                      View full menu
                    </button>
                  </div>

                  <div
                    className={`grid gap-6 ${
                      isCompactViewport
                        ? 'grid-cols-1'
                        : isTabletViewport
                        ? 'grid-cols-2'
                        : 'grid-cols-3'
                    }`}
                  >
                    {featuredItems.map((item) => {
                      const img = resolveMediaAsset(mediaAssets, item.imageId);
                      const cat = siteData.menuCategories.find((c) => c.id === item.categoryId);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onRouteChange({ page: 'menu-item', itemSlug: item.slug })}
                          style={{ borderColor: subtleBorder, backgroundColor }}
                          className={`text-left border overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 flex flex-col ${radiusClass}`}
                        >
                          <div className="aspect-[4/3] w-full overflow-hidden">
                            <SafeImage
                              src={img?.url}
                              alt={img?.alt || item.name}
                              className="w-full h-full object-cover"
                              fallbackLabel={item.name}
                            />
                          </div>
                          <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div className="space-y-1">
                              {cat && (
                                <p style={{ color: secondaryColor }} className="text-[11px] font-medium">
                                  {cat.name}
                                </p>
                              )}
                              <h3 style={{ fontFamily: typo.displayFont }} className="text-base font-semibold">
                                {item.name}
                              </h3>
                              <p style={{ color: mutedText }} className="text-xs leading-relaxed line-clamp-2">
                                {item.description}
                              </p>
                            </div>
                            <div
                              className="flex items-center justify-between pt-2 border-t text-xs font-semibold tabular-nums"
                              style={{ borderColor: subtleBorder }}
                            >
                              <span>{formatPrice(item.price, item.currency)}</span>
                              <span style={{ color: primaryColor }}>View details</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* About Section */}
            {siteData.sections.about && <section
              ref={aboutRef}
              style={{ borderColor: subtleBorder, scrollMarginTop: "6rem" }}
              className="border-t px-6 md:px-12 py-12 md:py-16"
            >
              <div
                className={`max-w-6xl mx-auto grid gap-8 items-stretch ${
                  isCompactViewport ? 'grid-cols-1' : 'grid-cols-12'
                }`}
              >
                <div className={isCompactViewport ? '' : 'col-span-5'}>
                  <div
                    className={`w-full h-full min-h-[240px] md:min-h-[320px] overflow-hidden border ${radiusClass}`}
                    style={{ borderColor: subtleBorder }}
                  >
                    <SafeImage
                      src={aboutImage?.url}
                      alt={aboutImage?.alt || siteData.about.heading}
                      className="w-full h-full object-cover"
                      fallbackLabel="Our story photo"
                    />
                  </div>
                </div>
                <div
                  className={`${
                    isCompactViewport ? '' : 'col-span-7'
                  } flex flex-col justify-center space-y-4`}
                >
                  <h2
                    style={{ fontFamily: typo.displayFont }}
                    className="text-2xl md:text-3xl font-semibold tracking-tight text-balance"
                  >
                    {siteData.about.heading || 'Our Story'}
                  </h2>
                  <p className="text-sm md:text-base leading-relaxed">{siteData.about.story}</p>
                  {siteData.about.supportingDescription && (
                    <p style={{ color: mutedText }} className="text-sm leading-relaxed">
                      {siteData.about.supportingDescription}
                    </p>
                  )}
                  {siteData.about.additionalInfo.enabled && (
                    <div
                      style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }}
                      className={`p-4 border text-xs space-y-1.5 mt-2 ${radiusClass}`}
                    >
                      {siteData.about.additionalInfo.foundedYear && (
                        <p className="font-medium">Established {siteData.about.additionalInfo.foundedYear}</p>
                      )}
                      {siteData.about.additionalInfo.originNote && (
                        <p style={{ color: mutedText }}>{siteData.about.additionalInfo.originNote}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>}

            {/* Gallery Section */}
            {siteData.sections.gallery && siteData.gallery.items.length > 0 && (
              <section
                ref={galleryRef}
                style={{ borderColor: subtleBorder, backgroundColor: surfaceBg, scrollMarginTop: "6rem" }}
                className="border-t px-6 md:px-12 py-12 md:py-16"
              >
                <div className="max-w-6xl mx-auto space-y-6">
                  <div className="max-w-xl space-y-1.5">
                    <h2
                      style={{ fontFamily: typo.displayFont }}
                      className="text-2xl md:text-3xl font-semibold tracking-tight"
                    >
                      {siteData.gallery.heading || 'Gallery'}
                    </h2>
                    {siteData.gallery.description && (
                      <p style={{ color: mutedText }} className="text-sm">
                        {siteData.gallery.description}
                      </p>
                    )}
                  </div>

                  <Carousel className="relative">
                    <CarouselContent className="-ml-0">
                      {siteData.gallery.items.map((gItem) => {
                        const img = resolveMediaAsset(mediaAssets, gItem.imageId);
                        return <CarouselItem key={gItem.id} className="pl-0 pr-4 sm:basis-1/2 lg:basis-1/3">
                          <figure className="space-y-2">
                            <div style={{ borderColor: subtleBorder }} className={`aspect-[4/3] overflow-hidden border ${radiusClass}`}>
                              <SafeImage src={img?.url} alt={gItem.alt || gItem.caption || 'Gallery image'} className="w-full h-full object-cover" fallbackLabel="Gallery photo" />
                            </div>
                            {gItem.caption && <figcaption style={{ color: mutedText }} className="text-xs leading-relaxed">{gItem.caption}</figcaption>}
                          </figure>
                        </CarouselItem>;
                      })}
                    </CarouselContent>
                    <CarouselPrevious />
                    <CarouselNext />
                  </Carousel>
                </div>
              </section>
            )}

            {/* Contact Section */}
            {siteData.sections.contact && <section
              ref={contactRef}
              style={{ borderColor: subtleBorder, scrollMarginTop: "6rem" }}
              className="border-t px-6 md:px-12 py-12 md:py-16"
            >
              <div
                className={`max-w-6xl mx-auto grid gap-8 ${
                  isCompactViewport ? 'grid-cols-1' : siteData.contact.mapAddress ? 'grid-cols-[minmax(0,1.8fr)_minmax(280px,1fr)]' : 'grid-cols-1'
                }`}
              >
                <div className={`grid min-w-0 gap-8 ${isCompactViewport ? 'grid-cols-1' : 'grid-cols-3'}`}>
                <div className="space-y-3">
                  <h2 style={{ fontFamily: typo.displayFont }} className="text-2xl font-semibold tracking-tight">
                    {siteData.contact.heading || 'Visit Us'}
                  </h2>
                  <div className="space-y-2 text-sm">
                    {siteData.contact.address && (
                      <div className="flex items-start gap-2.5">
                        <MapPin className="w-4 h-4 mt-0.5 shrink-0" style={{ color: secondaryColor }} />
                        <span>{siteData.contact.address}</span>
                      </div>
                    )}
                    {siteData.contact.phone && (
                      <div className="flex items-center gap-2.5">
                        <Phone className="w-4 h-4 shrink-0" style={{ color: secondaryColor }} />
                        <span className="tabular-nums">{siteData.contact.phone}</span>
                      </div>
                    )}
                    {siteData.contact.email && (
                      <div className="flex items-center gap-2.5">
                        <Mail className="w-4 h-4 shrink-0" style={{ color: secondaryColor }} />
                        <span>{siteData.contact.email}</span>
                      </div>
                    )}
                  </div>
                </div>

                {siteData.contact.openingHours.enabled && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <Clock className="w-4 h-4" style={{ color: secondaryColor }} />
                      Opening Hours
                    </h3>
                    <dl className="space-y-1.5 text-sm" style={{ color: mutedText }}>
                      <div className="flex justify-between gap-4">
                        <dt>Mon – Fri</dt>
                        <dd className="tabular-nums">{siteData.contact.openingHours.weekdays}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Saturday</dt>
                        <dd className="tabular-nums">{siteData.contact.openingHours.saturday}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Sunday</dt>
                        <dd className="tabular-nums">{siteData.contact.openingHours.sunday}</dd>
                      </div>
                    </dl>
                  </div>
                )}

                {siteData.contact.socialLinks.enabled && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">Follow & Connect</h3>
                    <div className="space-y-1.5 text-sm" style={{ color: mutedText }}>
                      {siteData.contact.socialLinks.instagram && <p>Instagram: {siteData.contact.socialLinks.instagramUrl ? <a href={siteData.contact.socialLinks.instagramUrl} target="_blank" rel="noopener noreferrer">{siteData.contact.socialLinks.instagram}</a> : siteData.contact.socialLinks.instagram}</p>}
                      {siteData.contact.socialLinks.facebook && <p>Facebook: {siteData.contact.socialLinks.facebookUrl ? <a href={siteData.contact.socialLinks.facebookUrl} target="_blank" rel="noopener noreferrer">{siteData.contact.socialLinks.facebook}</a> : siteData.contact.socialLinks.facebook}</p>}
                      {siteData.contact.socialLinks.whatsapp && <p className="tabular-nums">WhatsApp: {siteData.contact.socialLinks.whatsappUrl ? <a href={siteData.contact.socialLinks.whatsappUrl} target="_blank" rel="noopener noreferrer">{siteData.contact.socialLinks.whatsapp}</a> : siteData.contact.socialLinks.whatsapp}</p>}
                    </div>
                  </div>
                )}
                </div>
                {siteData.contact.mapCoordinates && <div className="reference-contact-map" style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }}><PublicLocationMap location={siteData.contact.mapCoordinates} label={`Map showing ${siteData.contact.mapAddress || siteData.hero.businessName}`} previewWindow={previewWindow} /></div>}
              </div>
            </section>}
          </div>
        )}

        {/* ROUTE 2: DEDICATED MENU PAGE */}
        {route.page === 'menu' && (
          <div className="px-6 md:px-12 py-12 min-h-[540px]">
            <div className="max-w-6xl mx-auto space-y-10">
              <div className="space-y-2 max-w-2xl pb-6 border-b" style={{ borderColor: subtleBorder }}>
                <p style={{ color: secondaryColor }} className="text-xs font-medium">
                  {siteData.hero.businessName}
                </p>
                <h1 style={{ fontFamily: typo.displayFont }} className="text-3xl md:text-4xl font-semibold tracking-tight">
                  Our Menu
                </h1>
                <p style={{ color: mutedText }} className="text-sm leading-relaxed">
                  Select any dish or beverage to view full preparation notes and ingredients.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" style={{ borderColor: subtleBorder }}>
                <label className="grid gap-1 text-xs font-medium sm:col-span-2 lg:col-span-2">Search
                  <span className="flex gap-2"><input aria-label="Search dishes and drinks" placeholder="Search dishes and drinks..." value={menuSearch} onChange={(event) => resetMenuFilter(setMenuSearch)(event.target.value)} className="min-w-0 flex-1 rounded-lg border bg-white/60 px-3 py-2.5 text-sm" />{menuSearch && <button type="button" onClick={() => resetMenuFilter(setMenuSearch)("")} className="rounded-lg border px-3">Clear</button>}</span>
                </label>
                <label className="grid gap-1 text-xs font-medium">Category
                  <select aria-label="Menu category" value={menuCategoryId} onChange={(event) => onRouteChange({ page: "menu", ...(event.target.value ? { categoryId: event.target.value } : {}) })} className="rounded-lg border bg-white/60 px-3 py-2.5 text-sm"><option value="">All Categories</option>{siteData.menuCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
                </label>
                <label className="grid gap-1 text-xs font-medium">Ratings
                  <select aria-label="Filter menu by rating" value={minimumRating} disabled={ratingState.loading} onChange={(event) => resetMenuFilter(setMinimumRating)(event.target.value as MenuRatingFilter)} className="rounded-lg border bg-white/60 px-3 py-2.5 text-sm disabled:opacity-60"><option value="">All ratings</option><option value="no-rating">No rating</option>{[5, 4, 3, 2, 1].map((value) => <option value={value} key={value}>{value} {value === 1 ? "star" : "stars"} &amp; up</option>)}</select>
                </label>
                <fieldset className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2 lg:col-span-1"><legend className="mb-1 text-xs font-medium">Price (ETB)</legend>
                  <input aria-label="Minimum price" type="number" min="0" step="0.01" placeholder="Min" value={minimumPrice} onChange={(event) => resetMenuFilter(setMinimumPrice)(event.target.value)} className="min-w-0 rounded-lg border bg-white/60 px-3 py-2.5 text-sm" />
                  <input aria-label="Maximum price" type="number" min="0" step="0.01" placeholder="Max" value={maximumPrice} onChange={(event) => resetMenuFilter(setMaximumPrice)(event.target.value)} className="min-w-0 rounded-lg border bg-white/60 px-3 py-2.5 text-sm" />
                  {(minimumPrice || maximumPrice) && <button type="button" onClick={() => { setMinimumPrice(""); setMaximumPrice(""); setMenuPage(1); }} className="justify-self-start rounded-lg border px-3 py-2 text-xs">Clear price</button>}
                </fieldset>
              </div>
              <p aria-live="polite" className="text-sm" style={{ color: mutedText }}>{filteredMenuItems.length} matching {filteredMenuItems.length === 1 ? "item" : "items"}{minimumRating === "no-rating" ? " without a public rating" : minimumRating ? ` rated ${minimumRating} stars & up` : ""}</p>
              {siteData.menuItems.length === 0 ? (
                <div style={{ borderColor: subtleBorder }} className={`p-10 border border-dashed text-center ${radiusClass}`}><p className="text-sm font-medium">Menu coming soon</p><p style={{ color: mutedText }} className="text-xs mt-1">Add categories and menu items in the Menu editor to display them here.</p></div>
              ) : filteredMenuItems.length === 0 ? (
                <div style={{ borderColor: subtleBorder }} className={`p-10 border border-dashed text-center ${radiusClass}`}><p className="text-base font-medium">No menu items match these filters</p><p style={{ color: mutedText }} className="mt-2 text-sm">Try another search or adjust your category, price, or rating filter.</p><button type="button" onClick={() => { setMenuSearch(""); setMinimumPrice(""); setMaximumPrice(""); setMinimumRating(""); setMenuPage(1); onRouteChange({ page: "menu" }); }} className="mt-4 rounded-lg border px-4 py-2 text-sm">Clear all filters</button></div>
              ) : (
                <>
                  {generatedMenuPresentation ? <div className={`cafe-generated-menu cafe-generated-menu--${generatedMenuPresentation}`} data-menu-layout={generatedMenuPresentation}>
                    {generatedMenuPresentation === "categorized" && generatedMenu?.categoryNavigation === "tabs" && <nav aria-label="Menu categories" className="cafe-generated-menu-tabs"><button aria-pressed={!menuCategoryId} onClick={() => { setMenuPage(1); onRouteChange({ page: "menu" }); }} type="button">All categories</button>{siteData.menuCategories.map((category) => <button aria-pressed={menuCategoryId === category.id} key={category.id} onClick={() => { setMenuPage(1); onRouteChange({ page: "menu", categoryId: category.id }); }} type="button">{category.name}</button>)}</nav>}
                    {generatedMenuPresentation === "image-card" ? <div className={`cafe-generated-image-grid ${isCompactViewport ? "is-compact" : isTabletViewport ? "is-tablet" : "is-desktop"}`}>
                      {visibleMenuItems.map((item) => { const category = siteData.menuCategories.find((entry) => entry.id === item.categoryId); const img = resolveMediaAsset(mediaAssets, item.imageId); return <article className={`cafe-generated-image-card ${radiusClass}`} data-image-placement={generatedMenu?.imagePlacement ?? "top"} key={`${item.categoryId}:${item.id}`}><button aria-label={`${item.name}, ${formatPrice(item.price, item.currency)}. View details`} className="cafe-generated-image-card__action" onClick={() => onRouteChange({ page: "menu-item", itemSlug: item.slug })} type="button">{img?.url ? <SafeImage src={img.url} alt={img.alt || item.name} className="cafe-generated-image-card__image" fallbackLabel={item.name}/> : <div aria-hidden="true" className="cafe-generated-image-card__placeholder">{category?.name ?? "Menu"}</div>}<span className="cafe-generated-image-card__copy"><span className="cafe-generated-image-card__title"><span><strong>{item.name}</strong>{category && <small>{category.name}</small>}</span><strong className="tabular-nums">{formatPrice(item.price, item.currency)}</strong></span>{item.description && <span className="cafe-generated-image-card__description">{item.description}</span>}{item.featured && <span className="cafe-generated-menu-featured">House favorite</span>}<RatingSummary summary={(() => { const ids = parseMenuItemRouteKey(item.slug); return ids ? ratingState.menuItems.get(`${ids[0]}/${ids[1]}`) : undefined; })()} /></span></button></article>; })}
                    </div> : generatedMenuPresentation === "categorized" ? <div className="cafe-generated-category-grid">{visibleMenuGroups.map(({ category, items }) => <section aria-labelledby={`menu-category-${category.id}`} className="cafe-generated-category-panel" key={category.id}><header><p>{category.type === "food" ? "From the kitchen" : category.type === "drinks" ? "From the bar" : "Menu category"}</p><h2 id={`menu-category-${category.id}`}>{category.name}</h2>{category.description && <span>{category.description}</span>}</header><ul>{items.map((item) => <li key={`${item.categoryId}:${item.id}`}><button aria-label={`${item.name}, ${formatPrice(item.price, item.currency)}. View details`} onClick={() => onRouteChange({ page: "menu-item", itemSlug: item.slug })} type="button"><span><strong>{item.name}</strong>{item.description && <small>{item.description}</small>}</span><strong className="tabular-nums">{formatPrice(item.price, item.currency)}</strong></button></li>)}</ul></section>)}</div> : <div className={`cafe-generated-menu-groups cafe-generated-menu-groups--${generatedMenuPresentation}`}>
                      {visibleMenuGroups.map(({ category, items }) => <section className="cafe-generated-menu-group" key={category.id}><header className="cafe-generated-menu-group__heading"><p>{category.type === "food" ? "Kitchen" : category.type === "drinks" ? "Coffee & drinks" : "Menu"}</p><h2>{category.name}</h2>{generatedMenuPresentation === "editorial" && category.description && <span>{category.description}</span>}</header><ul>{items.map((item) => <li key={`${item.categoryId}:${item.id}`}><button aria-label={`${item.name}, ${formatPrice(item.price, item.currency)}. View details`} onClick={() => onRouteChange({ page: "menu-item", itemSlug: item.slug })} type="button"><span className="cafe-generated-menu-row__copy"><strong>{item.name}</strong>{item.description && <small>{item.description}</small>}{item.featured && <em>House favorite</em>}</span><strong className="cafe-generated-menu-row__price tabular-nums">{formatPrice(item.price, item.currency)}</strong></button></li>)}</ul></section>)}
                    </div>}
                  </div> : <div className={`grid gap-5 ${isCompactViewport ? "grid-cols-1" : isTabletViewport ? "grid-cols-2" : "grid-cols-3"}`}>
                    {visibleMenuItems.map((item) => {
                      const category = siteData.menuCategories.find((entry) => entry.id === item.categoryId);
                      const img = resolveMediaAsset(mediaAssets, item.imageId);
                      return <button key={`${item.categoryId}:${item.id}`} type="button" onClick={() => onRouteChange({ page: "menu-item", itemSlug: item.slug })} style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }} className={`overflow-hidden border text-left hover:opacity-90 transition-opacity ${radiusClass}`}>
                        <div className="aspect-[4/3] overflow-hidden"><SafeImage src={img?.url} alt={img?.alt || item.name} className="h-full w-full object-cover" fallbackLabel="Photo" /></div>
                        <div className="space-y-2 p-4"><div className="flex items-baseline justify-between gap-3"><h2 style={{ fontFamily: typo.displayFont }} className="truncate text-base font-semibold">{item.name}</h2><span className="shrink-0 text-sm font-semibold tabular-nums">{formatPrice(item.price, item.currency)}</span></div><RatingSummary summary={(() => { const ids = parseMenuItemRouteKey(item.slug); return ids ? ratingState.menuItems.get(`${ids[0]}/${ids[1]}`) : undefined; })()} /><p style={{ color: mutedText }} className="line-clamp-2 text-xs leading-relaxed">{item.description}</p><div className="flex items-center justify-between gap-2"><span style={{ color: secondaryColor }} className="text-xs">{category?.name ?? "Menu"}</span>{item.featured && <span style={{ color: secondaryColor }} className="text-[11px] font-semibold">House Favorite</span>}</div></div>
                      </button>;
                    })}
                  </div>}
                  {filteredMenuItems.length > 7 && <nav aria-label="Menu pagination" className="flex flex-wrap items-center justify-center gap-4 pt-3"><button type="button" disabled={safeMenuPage <= 1} onClick={() => setMenuPage((page) => Math.max(1, page - 1))} className="rounded-lg border px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40">Previous</button><span aria-live="polite" className="text-sm">Page {safeMenuPage} of {menuPageCount}</span><button type="button" disabled={safeMenuPage >= menuPageCount} onClick={() => setMenuPage((page) => Math.min(menuPageCount, page + 1))} className="rounded-lg border px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40">Next</button></nav>}
                </>
              )}            </div>
          </div>
        )}

        {/* ROUTE 3: INDIVIDUAL MENU ITEM DETAIL PAGE */}
        {route.page === "menu-item" && selectedMenuItem && (
          <div className="px-6 md:px-12 py-12 min-h-[540px]">
            <div className="max-w-6xl mx-auto space-y-12">
              <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs" style={{ color: mutedText }}>
                <button type="button" onClick={() => onRouteChange({ page: "home" })} className="hover:underline">Home</button>
                <span aria-hidden="true">/</span>
                <button type="button" onClick={() => onRouteChange({ page: "menu" })} className="hover:underline">Menu</button>
                {selectedItemCategory && <><span aria-hidden="true">/</span><button type="button" onClick={() => onRouteChange({ page: "menu", categoryId: selectedItemCategory.id })} className="hover:underline">{selectedItemCategory.name}</button></>}
                <span aria-hidden="true">/</span><span aria-current="page" style={{ color: textColor }}>{selectedMenuItem.name}</span>
              </nav>

              <section className={"grid gap-8 lg:gap-14 items-center " + (isCompactViewport ? "grid-cols-1" : "grid-cols-2")}>
                <div className={"overflow-hidden border " + radiusClass} style={{ borderColor: subtleBorder }}>
                  <div className="aspect-[4/3] max-h-[520px]">
                    <SafeImage src={resolveMediaAsset(mediaAssets, selectedMenuItem.imageId)?.url} alt={resolveMediaAsset(mediaAssets, selectedMenuItem.imageId)?.alt || selectedMenuItem.name} className="w-full h-full object-cover" fallbackLabel={selectedMenuItem.name} />
                  </div>
                </div>
                <div className="max-w-xl space-y-5 py-2">
                  {selectedItemCategory && <p style={{ color: secondaryColor }} className="text-xs font-semibold uppercase tracking-[.16em]">{selectedItemCategory.name}</p>}
                  <h1 style={{ fontFamily: typo.displayFont }} className="text-3xl md:text-5xl font-semibold leading-tight tracking-tight">{selectedMenuItem.name}</h1>
                  {selectedMenuItem.description && <p style={{ color: mutedText }} className="max-w-lg text-sm md:text-base leading-relaxed">{selectedMenuItem.description.length > 190 ? selectedMenuItem.description.slice(0, 187).trimEnd() + "…" : selectedMenuItem.description}</p>}
                  <p style={{ color: primaryColor }} className="text-2xl font-semibold tabular-nums">{formatPrice(selectedMenuItem.price, selectedMenuItem.currency)}</p>
                  {selectedMenuItem.featured && <span style={{ color: secondaryColor, backgroundColor: surfaceBg }} className="inline-flex rounded-full px-3 py-1.5 text-xs font-semibold">House Favorite</span>}
                  <div style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }} className={"flex items-center gap-3 border p-4 text-sm " + radiusClass}>
                    <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: primaryColor }} />
                    <span>Available in-café</span>
                  </div>
                </div>
              </section>

              {selectedMenuItem.description && <section className="max-w-3xl space-y-3 border-t pt-8" style={{ borderColor: subtleBorder }}>
                <p style={{ color: secondaryColor }} className="text-xs font-semibold uppercase tracking-[.16em]">About this {selectedItemCategory?.type === "drinks" ? "drink" : selectedItemCategory?.type === "food" ? "dish" : "item"}</p>
                <h2 style={{ fontFamily: typo.displayFont }} className="text-2xl md:text-3xl font-semibold">About This {selectedItemCategory?.type === "drinks" ? "Drink" : selectedItemCategory?.type === "food" ? "Dish" : "Item"}</h2>
                <p style={{ color: mutedText }} className="text-sm md:text-base leading-relaxed">{selectedMenuItem.description}</p>
              </section>}

              <section style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }} className={"flex flex-col gap-5 border p-6 md:flex-row md:items-center md:justify-between " + radiusClass}>
                <div className="space-y-2">
                  <p style={{ color: secondaryColor }} className="text-xs font-semibold uppercase tracking-[.16em]">Visit the café</p>
                  <h2 style={{ fontFamily: typo.displayFont }} className="text-xl font-semibold">{siteData.hero.businessName}</h2>
                  {siteData.contact.address && <p style={{ color: mutedText }} className="text-sm">{siteData.contact.address}</p>}
                  {siteData.contact.phone && <a href={"tel:" + siteData.contact.phone.replace(/[^+\d]/gu, "")} className="inline-flex items-center gap-2 text-sm font-medium hover:underline"><Phone className="h-4 w-4" />{siteData.contact.phone}</a>}
                </div>
                <button type="button" onClick={() => onRouteChange({ page: "menu" })} style={{ backgroundColor: primaryColor, color: isColorDark(primaryColor) ? "#fff" : "#111827" }} className={"inline-flex min-h-11 items-center justify-center px-5 py-3 text-sm font-semibold " + buttonRadiusClass}>View Full Menu</button>
              </section>

              {publicReviews ?? previewReviews}

              {relatedItems.length > 0 && <section className="space-y-5">
                <div><p style={{ color: secondaryColor }} className="text-xs font-semibold uppercase tracking-[.16em]">From our menu</p><h2 style={{ fontFamily: typo.displayFont }} className="mt-2 text-2xl md:text-3xl font-semibold">You May Also Like</h2></div>
                <div className={"grid gap-5 " + (isCompactViewport ? "grid-cols-1" : isTabletViewport ? "grid-cols-2" : "grid-cols-3")}>
                  {relatedItems.map((item) => {
                    const asset = resolveMediaAsset(mediaAssets, item.imageId);
                    return <button key={item.id} type="button" onClick={() => onRouteChange({ page: "menu-item", itemSlug: item.slug })} style={{ borderColor: subtleBorder, backgroundColor: surfaceBg }} className={"overflow-hidden border text-left transition-opacity hover:opacity-90 " + radiusClass}>
                      <div className="aspect-[4/3] overflow-hidden"><SafeImage src={asset?.url} alt={asset?.alt || item.name} className="h-full w-full object-cover" fallbackLabel={item.name} /></div>
                      <div className="space-y-2 p-4"><div className="flex items-start justify-between gap-3"><h3 style={{ fontFamily: typo.displayFont }} className="font-semibold">{item.name}</h3><span className="shrink-0 text-sm font-semibold tabular-nums">{formatPrice(item.price, item.currency)}</span></div><p style={{ color: mutedText }} className="line-clamp-2 text-xs leading-relaxed">{item.description}</p><span style={{ color: secondaryColor }} className="text-xs">View item details →</span></div>
                    </button>;
                  })}
                </div>
              </section>}

            </div>
          </div>
        )}
      </div>
      <footer style={{ borderColor: subtleBorder, color: mutedText }} className="border-t px-6 md:px-12 py-6 text-center text-xs">
        © {new Date().getFullYear()} {siteData.hero.businessName}
        {platformBrandingEnabled && <span className="mt-1 block">Powered by Habesha Sites</span>}
      </footer>    </div>
  );
}
