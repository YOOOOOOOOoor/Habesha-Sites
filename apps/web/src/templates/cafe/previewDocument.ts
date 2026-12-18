const fontStylesheet = "<link rel=\"preconnect\" href=\"https://fonts.googleapis.com\"><link rel=\"preconnect\" href=\"https://fonts.gstatic.com\" crossorigin><link href=\"https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600;700&family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Manrope:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Playfair+Display:wght@400;500;600;700&display=swap\" rel=\"stylesheet\">";

/** Builds the isolated styling context shared by editor and marketing previews. */
export function createCafePreviewDocument(stylesheets: string, baseHref = "/"): string {
  const safeBaseHref = baseHref.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><base href="${safeBaseHref}">${fontStylesheet}${stylesheets}<style>html,body{margin:0;min-height:100%;}body{overflow-x:hidden;}</style></head><body></body></html>`;
}

export function collectCafePreviewStylesheets(documentRef: Document): string {
  return Array.from(documentRef.styleSheets).map((stylesheet) => {
    if (stylesheet.href) return `<link rel="stylesheet" href="${stylesheet.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">`;
    try {
      const css = Array.from(stylesheet.cssRules, (rule) => rule.cssText).join("\n");
      return css ? `<style>${css}</style>` : "";
    } catch {
      return "";
    }
  }).join("\n");
}
