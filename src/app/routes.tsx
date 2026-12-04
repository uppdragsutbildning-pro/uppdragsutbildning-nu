import { createBrowserRouter, Navigate } from "react-router";
import { Root } from "./components/Root";
import { HomePage } from "./components/pages/HomePage";
import { CatalogPage } from "./components/pages/CatalogPage";
import { TrainingDetailPage } from "./components/pages/TrainingDetailPage";
import { RequestCustomTrainingPage } from "./components/pages/RequestCustomTrainingPage";
import { LoginPage } from "./components/pages/LoginPage";
import { AdminDashboard } from "./components/pages/AdminDashboard";
import { NotFound } from "./components/pages/NotFound";
import { KompetensindexPage } from "./components/pages/KompetensindexPage";
import { OmTjansten } from "./components/pages/OmTjansten";
import { ProviderTermsPage } from "./components/pages/ProviderTermsPage";
import { AccountPage } from "./components/account/AccountPage";
import { SavedReportPage } from "./components/account/SavedReportPage";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { ProviderLayout } from "./components/provider/ProviderLayout";
import { ProviderDashboard } from "./components/provider/ProviderDashboard";
import { ProviderCoursesPage } from "./components/provider/ProviderCoursesPage";
import { ProviderCourseSkillsReviewPage } from "./components/provider/ProviderCourseSkillsReviewPage";
import { ProviderMarketplacesPage } from "./components/provider/ProviderMarketplacesPage";
import { ProviderCourseExcelImportPage } from "./components/provider/ProviderCourseExcelImportPage";
import { ProviderCoursePdfImportPage } from "./components/provider/ProviderCoursePdfImportPage";
import { ProviderCourseUrlImportPage } from "./components/provider/ProviderCourseUrlImportPage";
import { ProviderCourseFormPage } from "./components/provider/ProviderCourseFormPage";
import { ProviderApplicationsPage } from "./components/provider/ProviderApplicationsPage";
import { ProviderRequestsPage } from "./components/provider/ProviderRequestsPage";
import { ProviderTrainingRequestsPage } from "./components/provider/ProviderTrainingRequestsPage";
import { ProviderHistoryPage } from "./components/provider/ProviderHistoryPage";
import { ProviderTermsSettingsPage } from "./components/provider/ProviderTermsSettingsPage";
import { ProviderBillingPage } from "./components/provider/ProviderBillingPage";
import { AdminCourseEditPage } from "./components/admin/AdminCourseEditPage";
import { AdminCourseTaggingPage } from "./components/admin/AdminCourseTaggingPage";
import { MarketplaceFormPage } from "./components/admin/MarketplaceFormPage";
import { MarketplaceBrandingPage } from "./components/admin/MarketplaceBrandingPage";
import { MarketplaceCurationPage } from "./components/admin/MarketplaceCurationPage";
import { InvoiceDraftPrintPage } from "./components/admin/InvoiceDraftPrintPage";
import { SettlementPage } from "./components/admin/SettlementPage";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    children: [
      { index: true, Component: HomePage },
      { path: "catalog", Component: CatalogPage },
      { path: "kurs/:slug", Component: TrainingDetailPage },
      { path: "training/:id", Component: TrainingDetailPage },
      { path: "kompetensanalys", Component: KompetensindexPage },
      { path: "om-tjansten", Component: OmTjansten },
      { path: "leverantor/:id/villkor", Component: ProviderTermsPage },
      { path: "konto", Component: AccountPage },
      { path: "konto/rapport/:id", Component: SavedReportPage },
      { path: "efterfraga", Component: RequestCustomTrainingPage },
      // Gamla offertförfrågningsflödet är ersatt av efterfrågeformuläret; länkar fortsätter fungera.
      { path: "request", element: <Navigate to="/efterfraga" replace /> },
      { path: "request/:trainingId", element: <Navigate to="/efterfraga" replace /> },
      { path: "login", Component: LoginPage },
      {
        path: "admin",
        element: (
          <ProtectedRoute requireRole="admin">
            <AdminDashboard />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/fakturering/avrakning",
        element: (
          <ProtectedRoute requireRole="admin">
            <SettlementPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/fakturering/:id/utkast",
        element: (
          <ProtectedRoute requireRole="admin">
            <InvoiceDraftPrintPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/marketplaces/new",
        element: (
          <ProtectedRoute requireRole="admin">
            <MarketplaceFormPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/marketplaces/:id/edit",
        element: (
          <ProtectedRoute requireRole="admin">
            <MarketplaceFormPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/marketplaces/:id/branding",
        element: (
          <ProtectedRoute requireRole="admin">
            <MarketplaceBrandingPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/marketplaces/:id/curation",
        element: (
          <ProtectedRoute requireRole="admin">
            <MarketplaceCurationPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/tagging",
        element: (
          <ProtectedRoute requireRole="admin">
            <AdminCourseTaggingPage />
          </ProtectedRoute>
        )
      },
      {
        path: "admin/trainings/:id/edit",
        element: (
          <ProtectedRoute requireRole="admin">
            <AdminCourseEditPage />
          </ProtectedRoute>
        )
      },
      { path: "*", Component: NotFound },
    ],
  },
  {
    path: "/provider",
    element: (
      <ProtectedRoute requireRole="provider">
        <ProviderLayout />
      </ProtectedRoute>
    ),
    children: [
      { path: "dashboard", Component: ProviderDashboard },
      { path: "courses", Component: ProviderCoursesPage },
      { path: "courses/new", Component: ProviderCourseFormPage },
      { path: "courses/import-excel", Component: ProviderCourseExcelImportPage },
      { path: "courses/import-pdf", Component: ProviderCoursePdfImportPage },
      { path: "courses/import-url", Component: ProviderCourseUrlImportPage },
      { path: "courses/skills", Component: ProviderCourseSkillsReviewPage },
      { path: "courses/:id/edit", Component: ProviderCourseFormPage },
      { path: "marketplaces", Component: ProviderMarketplacesPage },
      { path: "applications", Component: ProviderApplicationsPage },
      { path: "efterfragningar", Component: ProviderTrainingRequestsPage },
      { path: "requests", Component: ProviderRequestsPage },
      { path: "history", Component: ProviderHistoryPage },
      { path: "fakturering", Component: ProviderBillingPage },
      { path: "villkor", Component: ProviderTermsSettingsPage },
    ],
  },
]);
