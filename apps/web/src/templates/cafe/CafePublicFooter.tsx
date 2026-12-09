import type { CafeWebsiteAnyContent } from "@habesha/contracts";
import { usePublicPlatformBranding } from "./platformBranding";

export function CafePublicFooter({ content }: { content: CafeWebsiteAnyContent; basePath: string }) {
  const platformBrandingEnabled = usePublicPlatformBranding();
  return <footer className="cafe-footer cafe-footer--minimal"><p>{"\u00a9"} {new Date().getFullYear()} {content.businessName}</p>{platformBrandingEnabled && <p className="cafe-platform-credit">Powered by Habesha Sites</p>}</footer>;
}
