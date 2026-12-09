import { createContext, useContext, type ReactNode } from "react";

const PublicPlatformBrandingContext = createContext(true);

export function PublicPlatformBrandingProvider({ enabled, children }: { enabled?: boolean; children: ReactNode }) {
  return <PublicPlatformBrandingContext.Provider value={enabled ?? true}>{children}</PublicPlatformBrandingContext.Provider>;
}

export function usePublicPlatformBranding() {
  return useContext(PublicPlatformBrandingContext);
}
