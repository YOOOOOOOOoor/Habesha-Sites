import { BrowserRouter, Route, Routes } from "react-router";
import { PublicLayout } from "@/app/layouts/PublicLayout";
import { AdminPage } from "@/routes/AdminPage";
import { HomePage } from "@/routes/HomePage";
import { NotFoundPage } from "@/routes/NotFoundPage";
import { PublicWebsitePage } from "@/routes/PublicWebsitePage";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";

interface AppRoutesProps {
  websiteData?: PublicWebsiteData;
}

export function AppRoutes({ websiteData }: AppRoutesProps) {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<HomePage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="site/:slug" element={<PublicWebsitePage websiteData={websiteData} />} />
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
