import { Suspense, lazy, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { ErrorBoundary } from "./components/ErrorBoundary";
import {
  FullScreenSessionSkeleton,
  RouteLoadingSkeleton,
} from "./components/LoadingSkeletons";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { SeasonalEffectsLayer } from "./components/SeasonalEffectsLayer";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { startAnimatedFavicon } from "./lib/animatedFavicon";
const HomePage = lazy(() =>
  import("./pages/HomePage").then((m) => ({ default: m.HomePage }))
);
const PublicLiveChartPage = lazy(() =>
  import("./pages/PublicLiveChartPage").then((m) => ({
    default: m.PublicLiveChartPage,
  }))
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const ForgotPasswordPage = lazy(() =>
  import("./pages/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  }))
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
const CandleRadarPage = lazy(() =>
  import("./pages/candle-radar/CandleRadarPage").then((m) => ({
    default: m.CandleRadarPage,
  }))
);
const SettingsPage = lazy(() =>
  import("./pages/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);
const WatcherPage = lazy(() =>
  import("./pages/watcher/WatcherPage").then((m) => ({
    default: m.WatcherPage,
  }))
);
const AboutPage = lazy(() =>
  import("./pages/about/AboutPage").then((m) => ({
    default: m.AboutPage,
  }))
);

function AppRoutes() {
  const { isLoading } = useAuth();
  const location = useLocation();
  const [introActive, setIntroActive] = useState(
    () => location.pathname !== "/auth/callback"
  );

  useEffect(() => {
    if (!introActive) return;
    const timer = window.setTimeout(() => {
      setIntroActive(false);
    }, 750);
    return () => window.clearTimeout(timer);
  }, [introActive]);

  if ((isLoading || introActive) && location.pathname !== "/auth/callback") {
    return <FullScreenSessionSkeleton label="Verifying your session..." />;
  }

  return (
    <Suspense fallback={<RouteLoadingSkeleton />}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/live-chart" element={<PublicLiveChartPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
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
          path="/candle-radar"
          element={
            <ProtectedRoute>
              <CandleRadarPage />
            </ProtectedRoute>
          }
        />
        <Route path="/screener" element={<Navigate to="/candle-radar" replace />} />
        <Route
          path="/watcher"
          element={
            <ProtectedRoute>
              <WatcherPage />
            </ProtectedRoute>
          }
        />
        <Route path="/track-record" element={<Navigate to="/watcher" replace />} />
        <Route
          path="/about"
          element={
            <ProtectedRoute>
              <AboutPage />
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
  );
}

export default function App() {
  useEffect(() => startAnimatedFavicon(), []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          <SeasonalEffectsLayer />
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
