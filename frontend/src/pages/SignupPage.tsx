import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { CandleMindLogo } from "../components/CandleMindLogo";
import { CandlestickGraphic } from "../components/CandlestickGraphic";
import { useAuth } from "../context/AuthContext";
import { ApiError, getGoogleAuthUrl } from "../lib/api";

export function SignupPage() {
  const { user, signup } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!acceptedTerms) {
      setError(
        "Please acknowledge that CandleMind provides analysis only and not financial advice."
      );
      return;
    }

    setSubmitting(true);
    try {
      await signup(email, password);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to create your account right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 bg-auth-form text-ink lg:grid-cols-12">
      {/* Left Brand Panel */}
      <aside className="hidden flex-col justify-between overflow-hidden border-r border-subtle bg-auth-panel py-10 lg:col-span-5 lg:flex">
        <div className="px-10">
          <Link to="/">
            <CandleMindLogo />
          </Link>
        </div>

        <div className="my-auto flex flex-col gap-10 py-8">
          <div className="px-10">
            <h2 className="text-4xl font-bold leading-tight tracking-tight text-ink">
              Trade with evidence,
              <br />
              not emotion.
            </h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-secondary">
              Every prediction shows its reasoning — the indicators, patterns,
              and news behind it. You place every trade yourself.
            </p>
          </div>

          <CandlestickGraphic />
        </div>

        <div className="px-10">
          <div className="rounded-xl border border-subtle bg-surface p-5 shadow-sm dark:shadow-none">
            <p className="text-base font-bold text-ink">No auto-trading</p>
            <p className="mt-1 text-xs text-ink-secondary">
              CandleMind analyzes and alerts — you stay in complete control.
            </p>
          </div>
        </div>
      </aside>

      {/* Right Form Panel */}
      <main className="relative flex flex-col justify-center bg-auth-form px-5 py-14 sm:px-10 lg:col-span-7 lg:py-12">
        <div className="mb-8 flex justify-center lg:hidden">
          <Link to="/">
            <CandleMindLogo />
          </Link>
        </div>

        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 text-center">
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              Create your account
            </h1>
            <p className="mt-1.5 text-sm text-ink-secondary">
              Start with manual charting — add AI predictions anytime
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-500 dark:text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-medium text-ink-secondary"
              >
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-medium text-ink-secondary"
              >
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-medium text-ink-secondary"
              >
                Confirm password
              </label>
              <input
                id="confirm-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-ink-secondary">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-subtle accent-amber-500"
              />
              <span>
                I understand CandleMind is a decision-support tool and does not
                provide financial advice or place trades automatically.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-brand py-2.5 text-sm font-semibold text-brand-fg transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Creating account..." : "Create account"}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-subtle" />
            <span className="text-xs text-ink-muted">or</span>
            <div className="h-px flex-1 bg-subtle" />
          </div>

          <a
            href={getGoogleAuthUrl()}
            className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-subtle bg-surface py-2.5 text-sm font-medium text-ink transition hover:border-brand/60 hover:bg-surface-muted"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.71 4.34-5.27 4.34-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.78 4.12 14.68 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.61-3.64 8.61-8.77 0-.59-.06-1.04-.14-1.48l.71-.45Z"
              />
            </svg>
            Continue with Google
          </a>

          <p className="mt-6 text-center text-xs text-ink-secondary">
            Already have an account?{" "}
            <Link
              to="/login"
              className="font-semibold text-brand-text hover:underline"
            >
              Log in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
