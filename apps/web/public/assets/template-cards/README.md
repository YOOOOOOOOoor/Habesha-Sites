# Template card images

Static card images for the four built-in Café & Bakery templates. Only the template cards use them (public
gallery, admin Template Library, customer template picker), through the mapping in
`src/templates/templateCardImages.tsx`. The Preview page and every other template keep the live render.

| File | Template id |
| --- | --- |
| signature.webp | modern-editorial |
| butter-crumb.webp | butter-crumb |
| heritage.webp | cafe-heritage |
| urban.webp | cafe-urban |

## How they were captured

Each image is a screenshot of the real rendered template, not a mockup or stock photo. Redo the one whose
hero changes, the same way, so all four keep the same crop:

1. Run the web app (`npm.cmd run dev`) and open `/templates/cafe-bakery/<template id>` in headless Chrome.
   The page shows the template's Original palette by default. Use light mode and `prefers-reduced-motion: reduce`
   so no entrance animation is caught half-way.
2. Set the viewport to exactly **2000 × 1250** (16:10) at device scale factor 1.
3. Hide the page's own chrome so the template starts at the top: the "All templates" bar above the template
   and the floating preview toolbar (`.template-preview-toolbar`). Scroll to the top.
4. Screenshot the viewport (2000 × 1250). At this size every hero fits whole: no headline, frame or seal is cut.
5. Scale to **800 × 500** with high-quality smoothing and save as WebP at quality 0.82 (each file is 15–30 KB).

Check the result in the cards at 1440 and 390 wide: the cards crop from the top (`object-fit: cover;
object-position: top`).
