import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { SeasonalEffectsLayer } from "./components/SeasonalEffectsLayer";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
const HomePage = lazy(() =>
  import("./pages/HomePage").then((m) => ({ default: m.HomePage }))
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const SignupPage = lazy(() =>
  import("./pages/SignupPage").then((m) => ({ default: m.SignupPage }))
);
const AuthCallbackPage = lazy(() =>
  import("./pages/AuthCallbackPage").then((m) => ({
    default: m.AuthCallbackPage,
  }))
);
const ChartPage = lazy(() =>
  import("./pages/chart/ChartPage").then((m) => ({ default: m.ChartPage }))
);
const DashboardPage = lazy(() =>
  import("./pages/dashboard/DashboardPage").then((m) => ({
    default: m.DashboardPage,
  }))
);
const NewsPage = lazy(() =>
  import("./pages/news/NewsPage").then((m) => ({ default: m.NewsPage }))
);
const ScreenerPage = lazy(() =>
  import("./pages/screener/ScreenerPage").then((m) => ({
    default: m.ScreenerPage,
  }))
);
const SettingsPage = lazy(() =>
  import("./pages/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);
const TrackRecordPage = lazy(() =>
  import("./pages/track-record/TrackRecordPage").then((m) => ({
    default: m.TrackRecordPage,
  }))
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas text-ink-secondary">
      <div className="flex items-center gap-2.5 rounded-xl border border-subtle bg-surface px-4 py-2.5 text-xs font-medium">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-brand" />
        Loading workspace...
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          <SeasonalEffectsLayer />
          <AuthProvider>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/chart"
                  element={
                    <ProtectedRoute>
                      <ChartPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/chart/:symbol"
                  element={
                    <ProtectedRoute>
                      <ChartPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/news"
                  element={
                    <ProtectedRoute>
                      <NewsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/screener"
                  element={
                    <ProtectedRoute>
                      <ScreenerPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/track-record"
                  element={
                    <ProtectedRoute>
                      <TrackRecordPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
