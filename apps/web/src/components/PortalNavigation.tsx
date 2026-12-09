export function portalSidebarClassName(collapsed: boolean) {
  return `sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 flex-col border-r border-[#E8E7E4] bg-[#FAF9F7] text-[#171717] transition-[width] duration-200 ease-out dark:border-[#252525] dark:bg-[#080808] dark:text-white lg:flex ${collapsed ? "w-[4.5rem]" : "w-[15.5rem]"}`;
}

export function portalNavigationItemClassName(active: boolean, collapsed: boolean) {
  return `group relative flex min-h-11 min-w-0 items-center ${collapsed ? "justify-center px-2" : "gap-3 px-3"} rounded-lg py-2 text-[13px] font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${active ? "bg-[#F1F1EF] text-[#BD9130] before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-[#D5A642] dark:bg-[#252525] dark:text-[#D5A642]" : "text-[#626262] hover:bg-[#F1F1EF] hover:text-[#171717] dark:text-[#B8B8B8] dark:hover:bg-[#1C1C1C] dark:hover:text-white"}`;
}

export const portalNavigationSectionHeadingClassName = "px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#626262] dark:text-[#858585]";
