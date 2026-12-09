# AI Studio reference inventory and Habesha integration

Reference inspected: `YOOOOOOOOoor/Habe-sites`, commit `935df4a0bfe75ed7bc7d2bc83b297b0ddf647f77`. The request attachment directory contained only the pasted request, so the linked repository was used as the available source. The repository has no backend and stores drafts, published data, and media in `localStorage`; those mechanisms are intentionally not part of the Habesha integration.

## Reference application

| Area | Reference implementation |
| --- | --- |
| App composition and navigation | `src/App.tsx`, `components/layout/GlobalSidebar.tsx`, `components/layout/EditorNavRail.tsx`, `components/workspace/GlobalAreaViews.tsx` |
| Shared editor controls | `components/ui/EditorPrimitives.tsx` |
| Homepage sections | `components/editor/HomeSectionEditors.tsx`: overview, hero, featured menu, about, gallery, contact |
| Menu | `components/editor/MenuEditor.tsx`: expandable categories, item summaries, add/edit forms, image selection, deletion confirmation, preview action |
| Design and settings | `components/editor/DesignEditor.tsx`, `components/editor/SettingsEditor.tsx` |
| Media | `components/editor/ImageLibrary.tsx`: curated and uploaded assets, selection, metadata editing, and upload management |
| Preview and public site | `components/preview/LiveWebsitePreview.tsx`, `components/preview/CafeWebsiteRenderer.tsx`, `components/public/PublicCafeSitePage.tsx` |
| Reference data and model | `types/editor.ts`, `data/initialSiteData.ts`, `utils/siteHelpers.ts` |
| Styles and assets | `index.css`; six source photos under `src/assets/images/` (hero, roasting/about, three menu photos, and cafe counter/gallery) |

The editor flow is global area → website structure → Home section or Menu/Design/Settings/Image Library → shared image picker or section form → live preview. The preview uses home, menu, and menu-item routes and switches its CSS layout at desktop, tablet, and mobile widths. The public renderer shares the same content model and route state as the preview.

## Habesha integration points

Habesha owns website content and persistence. The adapter boundary is `packages/contracts/src/cafeTemplate.ts` (V1/V2/V3 cafe schemas and upgrade functions); API-backed reads and writes are in `apps/web/src/features/websites/websiteApi.ts`; upload and media URL behavior remains in the website media API. `WebsiteContentEditorPage.tsx` normalizes old content to V3 for editor operations, updates the in-memory draft, and saves/publishes through the existing API. Public SSR receives the published `PublicWebsiteData` snapshot and selects the registered renderer in `apps/web/src/templates/registry.ts`.

Reference assets were copied into `apps/web/public/assets/` under their supplied filenames and are selectable as bundled paths. Customer uploads stay in the media API and are not replaced by reference files. No database migration is required for the content editor or renderer mapping.

## Current implementation mapping

- Workspace shell: `AdminLayout.tsx`, `WebsiteContentEditorPage.tsx`, `EditorNavigation.tsx`, and the editor workspace rules in `styles/global.css`.
- Section and menu forms: `WebsiteContentEditorPage.tsx`, `MenuEditorPanel.tsx`, `GalleryEditorPanel.tsx`, `FaqEditorPanel.tsx`, `PageEditorPanel.tsx`, and `ProductEditorPanel.tsx`.
- Public renderer and menu routes: `CafeWebsiteTemplate.tsx`, `FeaturedMenuItems.tsx`, `CafeMenuPages.tsx`, `ProductPublicPage.tsx`, `CafePublicFooter.tsx`, and `cafe.css`.
- Preview: `CafePreviewFrame.tsx`, `previewScale.ts`, and `previewNavigation.ts`. The iframe content width/height are the selected 1440×900, 768×1024, or 375×812 CSS viewport; the frame is scaled only to fit the editor.
- Backend APIs and published snapshots are unchanged; no localStorage persistence is used by this integration.
