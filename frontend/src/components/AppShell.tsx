import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext";
import { fetchAlerts } from "../lib/api";
import { CandleMindLogo } from "./CandleMindLogo";

interface AppShellProps {
  title: string;
  fullWidth?: boolean;
  children: ReactNode;
}

interface NavItem {
  label: string;
  to?: string;
  phaseHint?: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M9 9h6v6H9z" />
      </svg>
    ),
  },
  {
    label: "Charts",
    to: "/chart/BTC-USDT",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 3v18h18" />
        <path d="m19 9-5 5-4-4-3 3" />
      </svg>
    ),
  },
  {
    label: "Screener",
    to: "/screener",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
    ),
  },
  {
    label: "News",
    to: "/news",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
        <path d="M18 14h-8" />
        <path d="M15 18h-5" />
        <path d="M10 6h8v4h-8V6Z" />
      </svg>
    ),
  },
  {
    label: "Track Record",
    to: "/track-record",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 6h13" />
        <path d="M8 12h13" />
        <path d="M8 18h13" />
        <path d="M3 6h.01" />
        <path d="M3 12h.01" />
        <path d="M3 18h.01" />
      </svg>
    ),
  },
  {
    label: "Learn",
    phaseHint: "Soon",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />
      </svg>
    ),
  },
  {
    label: "Settings",
    to: "/settings",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    ),
  },
];

export function AppShell({
  title,
  fullWidth = false,
  children,
}: AppShellProps) {
  const { user, accessToken, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [triggeredAlertsCount, setTriggeredAlertsCount] = useState(0);

  useEffect(() => {
    if (!accessToken) {
      setTriggeredAlertsCount(0);
      return;
    }
    let cancelled = false;
    fetchAlerts(accessToken)
      .then((res) => {
        if (!cancelled) setTriggeredAlertsCount(res.triggered_count || 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [accessToken, location.pathname]);

  const initial = (user?.email?.charAt(0) ?? "U").toUpperCase();

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-subtle bg-rail/95 px-4 backdrop-blur">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-subtle text-ink-secondary hover:text-ink md:hidden"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          <Link to="/dashboard" className="flex items-center">
            <CandleMindLogo />
          </Link>

          <span className="hidden h-4 w-px bg-subtle sm:inline-block" />
          <span className="hidden text-sm font-semibold text-ink sm:inline-block">
            {title}
          </span>
        </div>

        <div className="relative flex items-center gap-2">
          <Link
            to="/track-record#alerts"
            aria-label="SL/TP Proximity Alerts"
            title={
              triggeredAlertsCount > 0
                ? `${triggeredAlertsCount} triggered alert(s)`
                : "View & manage SL/TP proximity alerts"
            }
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-subtle bg-surface-muted text-ink-secondary transition hover:border-brand/70 hover:text-ink"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {triggeredAlertsCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                {triggeredAlertsCount > 9 ? "9+" : triggeredAlertsCount}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Account menu"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-subtle bg-surface-muted text-xs font-bold text-ink transition hover:border-brand/70"
          >
            {initial}
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-11 z-40 w-56 rounded-xl border border-subtle bg-surface p-2 shadow-xl">
              <div className="border-b border-subtle px-3 py-2">
                <p className="truncate text-xs font-semibold text-ink">
                  {user?.email}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {user?.two_factor_enabled
                    ? "2FA Enabled"
                    : "2FA Not Enabled"}
                </p>
              </div>
              <div className="mt-1 space-y-0.5">
                <Link
                  to="/settings"
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
                >
                  Workspace &amp; Account Settings
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-500 transition hover:bg-rose-500/10"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <nav className="border-b border-subtle bg-rail px-4 py-3 md:hidden">
          <div className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.to &&
                (location.pathname === item.to ||
                  (item.to.startsWith("/chart") &&
                    location.pathname.startsWith("/chart")));
              if (!item.to) {
                return (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-ink-muted"
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      {item.label}
                    </span>
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px]">
                      {item.phaseHint}
                    </span>
                  </div>
                );
              }
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium ${
                    isActive
                      ? "bg-brand/15 text-brand-text"
                      : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {/* Body: Locked Left Icon Rail + Main Content */}
      <div className="flex flex-1">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-16 shrink-0 flex-col items-center gap-2 overflow-y-auto border-r border-subtle bg-rail py-4 md:flex">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.to &&
              (location.pathname === item.to ||
                (item.to.startsWith("/chart") &&
                  location.pathname.startsWith("/chart")));
            if (!item.to) {
              return (
                <div
                  key={item.label}
                  title={`${item.label} — Coming soon`}
                  className="flex h-10 w-10 cursor-not-allowed items-center justify-center rounded-lg text-ink-muted/60"
                >
                  {item.icon}
                </div>
              );
            }
            return (
              <Link
                key={item.label}
                to={item.to}
                title={item.label}
                aria-label={item.label}
                className={`flex h-10 w-10 items-center justify-center rounded-lg border transition ${
                  isActive
                    ? "border-brand/60 bg-brand/15 text-brand-text"
                    : "border-transparent text-ink-secondary hover:bg-surface-muted hover:text-ink"
                }`}
              >
                {item.icon}
              </Link>
            );
          })}
        </aside>

        <main
          className={
            fullWidth
              ? "flex-1 overflow-x-hidden px-2 py-2 sm:px-3"
              : "flex-1 overflow-x-hidden px-4 py-6 sm:px-6 lg:px-8"
          }
        >
          <div className={fullWidth ? "w-full" : "mx-auto max-w-6xl"}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
