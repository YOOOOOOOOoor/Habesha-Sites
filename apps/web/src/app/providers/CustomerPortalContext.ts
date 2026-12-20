import { createContext, useContext } from "react";
import type { CustomerDashboard, CustomerNotification } from "@habesha/contracts";
import type { fetchCustomerEntitlements, fetchCustomerOnboarding } from "@/features/customer/customerApi";

export interface CustomerPortalState {
  customerId?: string;
  dashboard?: CustomerDashboard;
  needsFirstWebsite: boolean;
  entitlements?: Awaited<ReturnType<typeof fetchCustomerEntitlements>>;
  notifications: CustomerNotification[];
  unreadCount?: number;
  unreadSupport: boolean;
  loading: boolean;
  dashboardError?: string;
  entitlementsError?: string;
  notificationsError?: string;
  retry(): void;
  getOnboarding?(): Promise<Awaited<ReturnType<typeof fetchCustomerOnboarding>>>;
  invalidateOnboarding?(): void;
  refreshOnboarding?(): Promise<void>;
  refreshNotifications(): Promise<void>;
  /** Opens the portal's sign-out confirmation (the focused first-website setup has no menu to sign out from). */
  requestSignOut?(): void;
  /** A self-registered customer who has not created their first website yet: the portal keeps them in setup. */
  firstWebsiteSetup?: boolean;
}

export const CustomerPortalContext = createContext<CustomerPortalState | undefined>(undefined);

export function useCustomerPortal(): CustomerPortalState {
  const value = useContext(CustomerPortalContext);
  if (!value) throw new Error("useCustomerPortal must be used inside CustomerPortalLayout.");
  return value;
}
