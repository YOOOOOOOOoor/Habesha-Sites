import { Navigate, useParams } from "react-router";
import { HomepageEditor } from "@/features/admin/homepageEditor/HomepageEditor";
import { HomepagePreviewFrame } from "@/features/admin/homepageEditor/HomepagePreviewFrame";

/**
 * The Home page editor at /admin/homepage. It takes the whole window (live preview beside the sections
 * panel), so it is routed outside the admin layout. Edits are saved as a draft and published from here.
 */
export function AdminHomepageEditorPage() {
  return <HomepageEditor />;
}

/** The editor's preview frame at /admin/homepage/preview: the real homepage rendering the editor's draft. */
export function AdminHomepagePreviewPage() {
  return <HomepagePreviewFrame />;
}

/** Links to the old section-by-section editor (/admin/homepage/content/:section) open that section in the new editor. */
const LEGACY_SECTIONS: Readonly<Record<string, string>> = { hero: "hero", features: "features", steps: "steps", examples: "templates", pricing: "pricing", faq: "faq", contact: "contact", footer: "footer" };
export const legacyHomepageSectionTarget = (section: string) => LEGACY_SECTIONS[section] ? `/admin/homepage?section=${LEGACY_SECTIONS[section]}` : "/admin/homepage";
export function LegacyHomepageSectionRedirect() {
  const { section = "" } = useParams();
  return <Navigate replace to={legacyHomepageSectionTarget(section)} />;
}
