import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, CircleUserRound, Home, Image, Images, Menu, PanelsTopLeft, Palette, Phone, Search, Settings2, Sparkles, Star, type LucideIcon } from "lucide-react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";

export type EditorToolPage = "pages" | "templates" | "appearance" | "seo" | "settings" | "images";

function NavigationAction({ active, icon: Icon, label, onClick, collapsed = false, tour }: { active: boolean; icon: LucideIcon; label: string; onClick: () => void; collapsed?: boolean; tour?: string }) {
  return <button aria-label={label} data-tour={tour} aria-current={active ? "page" : undefined} className={`editor-navigation-action group relative flex min-h-10 w-full items-center ${collapsed ? "justify-center px-1" : "gap-2.5 px-3"} rounded-lg py-2 text-left text-sm font-medium leading-5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`} onClick={onClick} title={collapsed ? label : undefined} type="button"><span className="editor-navigation-action-icon grid size-5 shrink-0 place-items-center"><Icon aria-hidden="true" size={16} /></span><span className={`editor-navigation-label ${collapsed ? "editor-navigation-label--collapsed" : ""}`}>{label}</span></button>;
}

export function EditorNavigation({ content, category = "cafe", selectedSectionId, selectedPageId, toolPage, onSelectHome, onSelectHomeSection, onSelectMenu, onSelectTool, onSelectPage, onCreatePage, canCreatePages = true, collapsed = false, showCollapseControl = false, onToggleCollapsed }: {
  content?: CafeWebsiteContentV3;
  category?: "cafe" | "restaurant";
  selectedSectionId: string;
  selectedPageId: string;
  toolPage?: EditorToolPage;
  onSelectHome: () => void;
  onSelectHomeSection: (sectionId: string) => void;
  onSelectMenu: () => void;
  onSelectTool: (page: Exclude<EditorToolPage, "pages">) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: () => void;
  canCreatePages?: boolean;
  collapsed?: boolean;
  showCollapseControl?: boolean;
  onToggleCollapsed?: () => void;
}) {
  const [homeExpanded, setHomeExpanded] = useState(true);
  const isHome = !toolPage && (selectedSectionId === "home-page" || selectedSectionId === "home" || selectedSectionId === "hero" || selectedSectionId === "featured-menu-items" || selectedSectionId === "about" || selectedSectionId === "introduction" || selectedSectionId === "pages" || selectedSectionId === "gallery" || selectedSectionId === "contact" || selectedSectionId === "faq" || selectedSectionId === "team");
  const cafeChildren: { id: string; label: string; icon: LucideIcon }[] = [
    { id: "home", label: "Hero", icon: PanelsTopLeft },
    { id: "featured-menu-items", label: "Featured Menu Items", icon: Sparkles },
    { id: "about", label: "About", icon: CircleUserRound },
    ...(content?.presentation.sections.some((section) => section.type === "gallery") ? [{ id: "gallery", label: "Gallery", icon: Images }] : []),
    { id: "contact", label: "Contact", icon: Phone },
  ];
  const restaurantChildren: { id: string; label: string; icon: LucideIcon }[] = [
    { id: "hero", label: "Hero", icon: PanelsTopLeft },
    { id: "introduction", label: "Introduction & About", icon: CircleUserRound },
    { id: "pages", label: "Pages & Navigation", icon: Menu },
    { id: "gallery", label: "Gallery", icon: Images },
    { id: "contact", label: "Contact", icon: Phone },
    { id: "faq", label: "FAQ", icon: Star },
    { id: "team", label: "Team & Testimonials", icon: CircleUserRound },
  ];
  const children = category === "restaurant" ? restaurantChildren : cafeChildren.filter((item) => item.id !== "gallery" || content?.presentation.sections.some((section) => section.type === "gallery"));
  return <nav aria-label="Website builder navigation" className={`editor-navigation ${collapsed ? "editor-navigation--collapsed" : ""}`} data-collapsed={collapsed}>
    {collapsed && showCollapseControl && <div className="flex justify-center"><button aria-label="Expand editor navigation" aria-expanded={false} className="inline-flex min-h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={onToggleCollapsed} title="Expand editor navigation" type="button"><ChevronRight aria-hidden="true" size={17} /></button></div>}
    <section aria-label={collapsed ? "Content" : undefined} aria-labelledby={!collapsed ? "editor-content-heading" : undefined}>
      <div className="editor-navigation-heading-row flex items-center justify-between gap-2 px-2 pb-2"><h2 id="editor-content-heading" className="editor-navigation-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">Content</h2>{showCollapseControl && !collapsed && <button aria-label="Collapse editor navigation" aria-expanded={true} className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={onToggleCollapsed} title="Collapse editor navigation" type="button"><ChevronLeft aria-hidden="true" size={15} /><span>Collapse</span></button>}</div>
      <div className={collapsed ? "space-y-1" : "space-y-1.5"}>
        <div className={`flex items-center ${collapsed ? "gap-0" : "gap-1"}`}><div className="min-w-0 flex-1"><NavigationAction active={isHome} collapsed={collapsed} icon={Home} label="Home" onClick={onSelectHome} /></div><button className={`grid shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${collapsed ? "size-7" : "size-9"}`} aria-label={`${homeExpanded ? "Collapse" : "Expand"} Home sections`} aria-expanded={homeExpanded} onClick={() => setHomeExpanded((value) => !value)} title={`${homeExpanded ? "Collapse" : "Expand"} Home sections`} type="button">{homeExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button></div>
        <div aria-hidden={!homeExpanded} className={`editor-navigation-home-subsections ${homeExpanded ? "editor-navigation-home-subsections--expanded" : ""}`}>
          <div className={`editor-navigation-home-subsections-inner ${collapsed ? "space-y-1" : "ml-4 space-y-1 border-l border-border pl-2"}`}>{children.map(({ id, label, icon: Icon }) => <button key={id} aria-label={label} aria-current={!toolPage && selectedSectionId === id ? "page" : undefined} className={`editor-navigation-subsection relative flex min-h-9 w-full items-center rounded-md ${collapsed ? "justify-center px-1" : "px-3"} py-1.5 text-left text-[13px] leading-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${!toolPage && selectedSectionId === id ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`} onClick={() => onSelectHomeSection(id)} tabIndex={homeExpanded ? 0 : -1} title={collapsed ? label : undefined} type="button"><Icon aria-hidden="true" className="editor-navigation-subsection-icon" size={16} /><span className={`editor-navigation-label editor-navigation-subsection-label ${collapsed ? "editor-navigation-label--collapsed" : ""}`}>{label}</span></button>)}</div>
        </div>
        <NavigationAction active={!toolPage && selectedSectionId === "menu"} collapsed={collapsed} icon={Menu} label="Menu" onClick={onSelectMenu} />
      </div>
    </section>
    <section aria-label={collapsed ? "Settings" : undefined} aria-labelledby={!collapsed ? "editor-settings-heading" : undefined} className={collapsed ? "border-t border-border pt-2" : ""}>
      <h2 id="editor-settings-heading" className="editor-navigation-heading px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Settings</h2>
      <div className={collapsed ? "space-y-1" : "space-y-1.5"}><NavigationAction active={toolPage === "seo"} collapsed={collapsed} icon={Search} label="SEO & Social" onClick={() => onSelectTool("seo")} /><NavigationAction active={toolPage === "settings"} collapsed={collapsed} icon={Settings2} label="Website Details" onClick={() => onSelectTool("settings")} /></div>
    </section>
    <section aria-label={collapsed ? "Appearance and setup" : undefined} aria-labelledby={!collapsed ? "editor-appearance-heading" : undefined} className={collapsed ? "border-t border-border pt-2" : ""}>
      <h2 id="editor-appearance-heading" className="editor-navigation-heading px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Appearance &amp; Setup</h2>
      <div className={collapsed ? "space-y-1" : "space-y-1.5"}><NavigationAction active={toolPage === "appearance" || toolPage === "templates"} collapsed={collapsed} icon={Palette} label="Design" onClick={() => onSelectTool("appearance")} /><NavigationAction active={toolPage === "images"} collapsed={collapsed} icon={Image} label="Image Library" onClick={() => onSelectTool("images")} tour="images" /></div>
    </section>
  </nav>;
}
