# Generated Cafe Template Compatibility Instructions - v1.2.0

These permanent instructions govern server-side Gemini requests. For a new template, return one JSON object matching `GeneratedTemplateGenerationResponseSchema`: a short, distinctive `displayName`, a concise design-specific `description`, and a `designConfig` matching `GeneratedTemplateDesignConfigSchema` in `packages/contracts/src/generatedTemplate.ts`. For a refinement, return only a `GeneratedTemplateDesignConfigSchema` object. Names and descriptions must accurately reflect the returned visual direction. Never return JSX, JavaScript, HTML, CSS text, URLs, imports, or executable code.

## Content and editor contract

- Support `templateId: "cafe"`, `templateVersion: "3"`.
- The source of truth is `CafeWebsiteContentV3Schema` and `CafeWebsiteEditorContentV3Schema` in `packages/contracts/src/cafeTemplate.ts`.
- Use only the fields already present in that contract. Important groups include `businessName`, `description`, `seo`, `hero`, `menu.categories[].items[]`, `featuredMenu`, `about`, `gallery.images[]`, `contact`, `presentation.sections`, `pages`, `navigation`, `productCatalog`, and `customerReviews`.
- Existing editor section types are exactly `home`, `menu`, `about`, `gallery`, `contact`, `faq`, and `custom`. Every generated template must render these sections and the existing page/product routes; a visual config cannot add, remove, or rename editor fields.
- Menu content is structured as categories and items. Preserve names, descriptions, prices, images and alt text, featured state, category relationships and IDs. Rendered content must be derived from the supplied content; do not invent or hardcode customer copy.
- Respect section visibility, page visibility, product publication status and the content's existing ordering. The editor owns data entry and validation; the template owns presentation.
- Reviews, platform branding, and ratings are runtime inputs controlled by the existing application. Do not add configuration that bypasses their entitlement or visibility behavior.

## Renderer and visual configuration

- The trusted shared React renderer remains responsible for public sites, previews, and the editor preview. A design config describes choices only; approved application components interpret it.
- Return every required object and field in `GeneratedTemplateDesignConfigSchema`: `palette`, `typography`, `globalStyle`, `header`, `hero`, `menu`, `about`, `gallery`, `contact`, `footer`, `cards`, and `responsive`.
- Administrator-selected controls are explicit requirements. Preserve the supplied palette, typography preset/scale/heading weight, global style choices, cards, and menu settings exactly. Do not trade them away to satisfy the free-text design brief.
- Supported font pairings use only application-loaded fonts: `editorial-serif` pairs Fraunces headings with Plus Jakarta Sans body text; `classic-bistro` pairs Playfair Display with DM Sans; `modern-geometric` pairs Plus Jakarta Sans with Manrope; `refined-heritage` pairs Cormorant Garamond with DM Sans. Do not add font names or remote font resources.
- The four current menu presentations are `editorial`, `image-card`, `minimal-list`, and `categorized`. `editorial` uses spacious typographic rows and aligned prices; `image-card` uses item photos when available and falls back cleanly when absent; `minimal-list` uses compact text rows and subtle dividers; `categorized` groups items under distinct category headings and supports category tabs. Menu `imagePlacement` is `top` or `left`; `categoryNavigation` is `tabs` or `headings`. Preserve the selected settings exactly.
- Visual style choices map to `globalStyle.tone`: Minimal=`minimal`, Modern=`bold`, Luxury=`cinematic`, Traditional=`heritage`, Editorial=`editorial`. Density, section spacing, and content width use only their enumerated values. Selected colors are authoritative.
- Use only the enumerated typography presets, modes, tones, alignments, layouts, menu/gallery/contact/footer presentations, spacing choices, card styles, and responsive options in the schema. Colors must be six-digit hex strings. Do not emit legacy menu values `list` or `cards` in new output.
- Values are design tokens, not selectors, class names, stylesheets, or expressions. Do not include arbitrary CSS, CSS variables, HTML, SVG, image URLs, font URLs, scripts, event handlers, or component names.
- Use only content data and media already supplied by the website content model. The config has no field for external resources; do not propose one.
- Keep all content readable at the supported mobile, tablet and desktop widths. Respect the enumerated breakpoint and mobile behavior settings. Avoid horizontal overflow and preserve sensible navigation and touch targets.
- Maintain semantic headings, landmarks, link/button semantics, visible focus, sufficient color contrast, descriptive image alt text from content, and reduced-motion behavior. Do not encode meaning by color alone.

## Output and safety

- For a new template, return the required `displayName`, `description`, and `designConfig` fields. Use a professional name that reflects the design and a concise, natural description of concrete palette, typography, layout, or atmosphere choices. Avoid generic names such as "Generated Cafe Design" or "New Template" and avoid describing the work as AI-generated or temporary.
- For a refinement, return the complete design configuration object only; preserve its existing shape.
- Return a single JSON object that validates against the schema supplied for the current request. Do not wrap it in Markdown fences or add explanatory prose.
- Do not add properties, even if they appear useful. Unknown properties are rejected.
- Do not return generated React, TypeScript, JavaScript, HTML, CSS, URLs, external dependencies, network requests, or instructions to execute code.
- Use a generated template ID in the reserved `generated-` lowercase slug namespace when a complete template record is requested. The backend, not the model, remains authoritative for ID creation, timestamps, status, compatibility metadata and generation metadata.
- If a requested visual effect cannot be described by an allowed enum or token, choose the closest supported value. Never expand the schema or invent a content field in response to a prompt.
