import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext";
import { deleteAlert, fetchAlerts, type AlertDto } from "../lib/api";
import { CandleMindLogo } from "./CandleMindLogo";
import { NotificationCenterPanel } from "./NotificationCenterPanel";

interface AppShellProps {
  title: string;
  fullWidth?: boolean;
  leftSidebarOverride?: ReactNode;
  headerContent?: ReactNode;
  compactLogo?: boolean;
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
    label: "CandleRadar",
    to: "/candle-radar",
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
    label: "Watcher",
    to: "/watcher",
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
    label: "About",
    to: "/about",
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
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4" />
        <path d="M12 8h.01" />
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
  leftSidebarOverride,
  headerContent,
  compactLogo = false,
  children,
}: AppShellProps) {
  const { user, accessToken, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [alertsList, setAlertsList] = useState<AlertDto[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!accessToken) {
      setAlertsList([]);
      setUnreadCount(0);
      return;
    }
    let cancelled = false;
    setAlertsLoading(true);
    fetchAlerts(accessToken)
      .then((res) => {
        if (cancelled) return;
        const list = res.alerts ?? [];
        setAlertsList(list);
        try {
          const raw = localStorage.getItem("candlemind_read_notifications_v1");
          const readSet = new Set<string>(raw ? JSON.parse(raw) : []);
          setUnreadCount(list.filter((a) => !readSet.has(a.id)).length);
        } catch {
          setUnreadCount(res.triggered_count || list.length);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAlertsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, location.pathname, notifOpen]);

  async function handleDismissAlert(id: string) {
    if (!accessToken) return;
    setAlertsList((prev) => prev.filter((a) => a.id !== id));
    try {
      await deleteAlert(accessToken, id);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);

  const initial = (user?.email?.charAt(0) ?? "U").toUpperCase();

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-1.5 border-b border-subtle bg-rail/95 px-2 backdrop-blur sm:gap-2 sm:px-4 md:pl-0">
        <div
          className={`flex min-w-0 items-center ${
            headerContent ? "flex-1 gap-1.5 sm:gap-3" : "gap-3 sm:gap-4"
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-subtle text-ink-secondary hover:text-ink sm:h-9 sm:w-9 md:hidden ${
              compactLogo ? "ml-0.5 sm:ml-1" : ""
            }`}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          <Link
            to="/dashboard"
            className={`shrink-0 items-center ${
              compactLogo && headerContent ? "hidden sm:flex" : "flex"
            }`}
          >
            <CandleMindLogo compact={compactLogo} alignWithSidebar />
          </Link>

          {headerContent ? (
            <div className="min-w-0 flex-1">{headerContent}</div>
          ) : (
            <>
              <span className="hidden h-4 w-px bg-subtle sm:inline-block" />
              <span className="hidden text-sm font-semibold text-ink sm:inline-block">
                {title}
              </span>
            </>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setNotifOpen((prev) => !prev);
            }}
            aria-label="Notifications"
            title={
              unreadCount > 0
                ? `${unreadCount} unread notification(s)`
                : "Open notifications"
            }
            className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full border transition sm:h-9 sm:w-9 ${
              notifOpen
                ? "border-amber-500/70 bg-amber-500/15 text-amber-500 dark:text-amber-400"
                : "border-subtle bg-surface-muted text-ink-secondary hover:border-brand/70 hover:text-ink"
            }`}
          >
            <svg
              width="15"
              height="15"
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
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Account menu"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-subtle bg-surface-muted text-xs font-bold text-ink transition hover:border-brand/70 sm:h-9 sm:w-9"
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

      {/* Mobile Slide-Over Left Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 flex w-64 max-w-[82vw] flex-col border-r border-subtle bg-rail shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-subtle px-4">
              <Link
                to="/dashboard"
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center"
              >
                <CandleMindLogo />
              </Link>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle text-ink-secondary hover:text-ink"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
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
                      className="flex items-center justify-between rounded-lg px-3 py-2.5 text-xs text-ink-muted"
                    >
                      <span className="flex items-center gap-3">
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
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition ${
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
            </nav>
          </aside>
        </div>
      )}

      {/* Body: Locked Left Icon Rail (or Chart Drawing Toolbar override) + Main Content */}
      <div className="flex flex-1">
        <aside
          className={`sticky top-14 hidden h-[calc(100vh-3.5rem)] w-16 shrink-0 flex-col items-center overflow-y-auto border-r border-subtle bg-rail md:flex ${
            leftSidebarOverride ? "py-2" : "gap-2 py-4"
          }`}
        >
          {leftSidebarOverride
            ? leftSidebarOverride
            : NAV_ITEMS.map((item) => {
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
              ? "min-w-0 flex-1 overflow-x-clip px-2 py-2 sm:px-3"
              : "min-w-0 flex-1 overflow-x-clip px-4 py-6 sm:px-6 lg:px-8"
          }
        >
          <div className={fullWidth ? "w-full" : "mx-auto max-w-6xl"}>
            {children}
          </div>
        </main>
      </div>

      <NotificationCenterPanel
        open={notifOpen}
        alerts={alertsList}
        loading={alertsLoading}
        onClose={() => setNotifOpen(false)}
        onDismiss={(id) => void handleDismissAlert(id)}
        onUnreadChange={setUnreadCount}
      />
    </div>
  );
}
