import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <span className="text-lg font-bold tracking-tight text-white">
            CandleMind
          </span>
          <div className="flex items-center gap-4">
            <Link
              to="/settings"
              className="text-sm font-medium text-slate-300 hover:text-emerald-300"
            >
              Security Settings
            </Link>
            <span className="hidden text-sm text-slate-400 sm:inline">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-2xl font-bold text-white">Welcome back</h1>
        <p className="mt-2 text-sm text-slate-400">
          You are signed in as{" "}
          <span className="font-medium text-slate-200">{user?.email}</span>.
          Your session stays active across page refreshes via refresh tokens.
        </p>

        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Sign-in Method
            </p>
            <p className="mt-1 text-base font-semibold capitalize text-white">
              {user?.auth_provider}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Two-Factor Auth
            </p>
            <p
              className={`mt-1 text-base font-semibold ${
                user?.two_factor_enabled ? "text-emerald-400" : "text-amber-300"
              }`}
            >
              {user?.two_factor_enabled
                ? user.two_factor_method === "totp"
                  ? "Enabled (Authenticator)"
                  : "Enabled (Email OTP)"
                : "Not enabled"}
            </p>
            <Link
              to="/settings"
              className="mt-2 inline-block text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Manage 2FA →
            </Link>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Trading Mode
            </p>
            <p className="mt-1 text-base font-semibold text-emerald-400">
              Analysis Only (No Auto-Trading)
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
