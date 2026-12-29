import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { PublicLayout } from "@/app/layouts/PublicLayout";
import { PublicMarketingLayout } from "@/app/layouts/PublicMarketingLayout";
import { AdminPage } from "@/routes/AdminPage";
import { AdminLoginPage } from "@/routes/AdminLoginPage";
import { AdminRoute } from "@/routes/AdminRoute";
import { AdminLayout } from "@/app/layouts/AdminLayout";
import { WebsitesPage } from "@/routes/WebsitesPage";
import { CreateWebsitePage } from "@/routes/CreateWebsitePage";
import { WebsiteSettingsPage } from "@/routes/WebsiteSettingsPage";
import { WebsiteContentEditorPage } from "@/routes/WebsiteContentEditorPage";
import { HomePage } from "@/routes/HomePage";
import { TemplatePreviewPage } from "@/routes/TemplatePreviewPage";
import { NotFoundPage } from "@/routes/NotFoundPage";
import { PublicWebsitePage } from "@/routes/PublicWebsitePage";
import { CustomerAuthPage } from "@/routes/CustomerAuthPage";
import { CustomerRoute } from "@/routes/CustomerRoute";
import { CustomerOnboardingPage } from "@/routes/CustomerOnboardingPage";
import { CustomerDashboardPage } from "@/routes/CustomerDashboardPage";
import { CustomerAccountPage } from "@/routes/CustomerAccountPage";
import { CustomerPasswordRecoveryPage } from "@/routes/CustomerPasswordRecoveryPage";
import { CustomerWebsiteEditorLayout } from "@/routes/CustomerWebsiteEditorLayout";
import { CustomerSubscriptionPage } from "@/routes/CustomerSubscriptionPage";
import { AdminSubscriptionsPage } from "@/routes/AdminSubscriptionsPage";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";
import { AdminCustomersPage } from "@/routes/AdminCustomersPage";
import { AdminCustomerDetailPage } from "@/routes/AdminCustomerDetailPage";
import { AdminPaymentsPage } from "@/routes/AdminPaymentsPage";
import { AdminPaymentAccountsPage } from "@/routes/AdminPaymentAccountsPage";
import { AdminPublishingApprovalPage } from "@/routes/AdminPublishingApprovalPage";
import { AdminActivityPage } from "@/routes/AdminActivityPage";
import { AdminEmailDeliveriesPage } from "@/routes/AdminEmailDeliveriesPage";
import { AdminEmailDeliveryDetailPage } from "@/routes/AdminEmailDeliveryDetailPage";
import { WebsiteTeamPage } from "@/routes/WebsiteTeamPage";
import { CustomerNotificationsPage } from "@/routes/CustomerNotificationsPage";
import { CustomerInvitationPage } from "@/routes/CustomerInvitationPage";
import { CustomerSupportPage } from "@/routes/CustomerSupportPage";
import { AdminSupportPage } from "@/routes/AdminSupportPage";
import { WebsiteAnalyticsPage } from "@/routes/WebsiteAnalyticsPage";
import { WebsiteReviewsPage } from "@/routes/WebsiteReviewsPage";
import { CustomerPortalLayout } from "@/app/layouts/CustomerPortalLayout";
import { CustomerWebsitesPage } from "@/routes/CustomerWebsitesPage";
import { CustomerTeamPage } from "@/routes/CustomerTeamPage";
import { CustomerAnalyticsPage } from "@/routes/CustomerAnalyticsPage";
import { CustomerActivationPage } from "@/routes/CustomerActivationPage";
import { CustomerOwnerInvitationPage } from "@/routes/CustomerOwnerInvitationPage";
import { AdminAnalyticsPage } from "@/routes/AdminAnalyticsPage";
import { AdminHiddenTemplatesPage, AdminTemplateDefaultsPage, AdminTemplatesPage } from "@/routes/AdminTemplatesPage";
import { CustomerReviewsPage } from "@/routes/CustomerReviewsPage";
import { WebsiteOrdersPage } from "@/routes/WebsiteOrdersPage";
import { TEMPLATES_SECTION_STATE } from "@/features/marketing/marketingNavigation";
import { AdminHomepageEditorPage, AdminHomepagePreviewPage, LegacyHomepageSectionRedirect } from "@/routes/AdminHomepageEditorPage";

/** Replaces a moved path with its new one, keeping the query string, hash and navigation state. */
export function movedPath(to: string, location: { search: string; hash: string }): string {
  return `${to}${location.search}${location.hash}`;
}

export function MovedPage({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate replace state={location.state} to={movedPath(to, location)} />;
}

interface AppRoutesProps {
  websiteData?: PublicWebsiteData;
}

export function AppRoutes({ websiteData }: AppRoutesProps) {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route element={<PublicMarketingLayout />}>
          <Route index element={<HomePage />} />
          {/* The templates gallery is the homepage's Templates section; the server also answers /templates with a 301. */}
          <Route path="templates" element={<Navigate replace state={TEMPLATES_SECTION_STATE} to="/" />} />
          <Route path="templates/:category/:slug" element={<TemplatePreviewPage />} />
        </Route>
        {/* Administrator sign-in. /admin/login no longer exists and renders the not-found page. */}
        <Route path="gentesyor/login" element={<AdminLoginPage />} />
        <Route path="login" element={<CustomerAuthPage mode="login" />} />
        <Route path="register" element={<CustomerAuthPage mode="register" />} />
        {/* Old customer sign-in paths (in emails already sent); the server also answers them with a 301. */}
        <Route path="customer/login" element={<MovedPage to="/login" />} />
        <Route path="customer/register" element={<MovedPage to="/register" />} />
        <Route path="customer/activate" element={<CustomerActivationPage />} />
        <Route path="customer/forgot-password" element={<CustomerPasswordRecoveryPage mode="request" />} />
        <Route path="customer/reset-password" element={<CustomerPasswordRecoveryPage mode="reset" />} />
        <Route path="customer/invitations" element={<CustomerInvitationPage />} />
        <Route path="customer/owner-invitations" element={<CustomerOwnerInvitationPage />} />
        <Route element={<CustomerRoute />}>
          <Route element={<CustomerPortalLayout />}>
            <Route path="customer/onboarding" element={<CustomerOnboardingPage />} />
            <Route path="customer/dashboard" element={<CustomerDashboardPage />} />
            <Route path="customer/websites" element={<CustomerWebsitesPage />} />
            <Route path="customer/reviews" element={<CustomerReviewsPage />} />
            <Route path="customer/team" element={<CustomerTeamPage />} />
            <Route path="customer/analytics" element={<CustomerAnalyticsPage />} />
            <Route path="customer/account" element={<CustomerAccountPage />} />
            <Route path="customer/settings" element={<CustomerAccountPage showAppearance />} />
            <Route path="customer/notifications" element={<CustomerNotificationsPage />} />
            <Route path="customer/support" element={<CustomerSupportPage />} />
            <Route path="customer/support/:conversationId" element={<CustomerSupportPage />} />
            <Route path="customer/subscription" element={<CustomerSubscriptionPage />} />
            <Route path="customer/websites/:websiteId/settings" element={<WebsiteSettingsPage />} />
            <Route path="customer/websites/:websiteId/analytics" element={<WebsiteAnalyticsPage />} />
            <Route path="customer/websites/:websiteId/reviews" element={<WebsiteReviewsPage />} />
            <Route path="customer/websites/:websiteId/orders" element={<WebsiteOrdersPage />} />
            <Route path="customer/websites/:websiteId/team" element={<WebsiteTeamPage />} />
          </Route>
          <Route element={<CustomerWebsiteEditorLayout />}>
            <Route path="customer/websites/:websiteId/editor" element={<WebsiteContentEditorPage />} />
          </Route>
        </Route>
        {/* The Home page editor preview frame: renders only what the editor posts to it, so it needs no session check (draft-only images are still served to administrators only). */}
        <Route path="admin/homepage/preview" element={<AdminHomepagePreviewPage />} />
        <Route element={<AdminRoute />}>
          <Route path="admin/homepage" element={<AdminHomepageEditorPage />} />
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<AdminPage />} />
            <Route path="analytics" element={<AdminAnalyticsPage />} />
            <Route path="templates/hidden" element={<AdminHiddenTemplatesPage />} />
            <Route path="templates" element={<AdminTemplatesPage />} />
            <Route path="template-defaults/:templateId" element={<AdminTemplateDefaultsPage />} />
            <Route path="customers" element={<AdminCustomersPage />} />
            <Route path="customers/:customerId" element={<AdminCustomerDetailPage />} />
            <Route path="payments" element={<AdminPaymentsPage />} />
            <Route path="support/*" element={<AdminSupportPage />} />
            <Route path="payment-accounts" element={<AdminPaymentAccountsPage />} />
            <Route path="publishing-approval" element={<AdminPublishingApprovalPage />} />
            <Route path="activity" element={<AdminActivityPage />} />
            <Route path="email-deliveries" element={<AdminEmailDeliveriesPage />} />
            <Route path="email-deliveries/:deliveryId" element={<AdminEmailDeliveryDetailPage />} />
            <Route path="homepage/content/:section" element={<LegacyHomepageSectionRedirect />} />
            <Route path="homepage/platform-configuration" element={<Navigate replace to="/admin/subscriptions?tab=plans" />} />
            <Route path="websites" element={<WebsitesPage />} />
            <Route path="websites/new" element={<CreateWebsitePage />} />
            <Route path="websites/:websiteId/settings" element={<WebsiteSettingsPage />} />
            <Route path="websites/:websiteId/editor" element={<WebsiteContentEditorPage />} />
            <Route path="plans" element={<Navigate replace to="/admin/subscriptions?tab=plans" />} />
            <Route path="subscriptions" element={<AdminSubscriptionsPage />} />
          </Route>
        </Route>
        <Route path="site/:slug/*" element={<PublicWebsitePage websiteData={websiteData} />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export function AppRouter({ websiteData }: AppRoutesProps) {
  return (
    <BrowserRouter>
      <AppRoutes websiteData={websiteData} />
    </BrowserRouter>
  );
}
