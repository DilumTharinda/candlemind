import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { CandleMindLogo } from "../components/CandleMindLogo";
import { CandlestickGraphic } from "../components/CandlestickGraphic";
import { useAuth } from "../context/AuthContext";
import { ApiError, getGoogleAuthUrl } from "../lib/api";

interface PendingTwoFactor {
  token: string;
  method: "totp" | "email_otp";
  message: string;
}

export function LoginPage() {
  const { user, login, verify2FA } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialTwoFactorToken = searchParams.get("two_factor_token");
  const initialMethod = searchParams.get("method");
  const initialOAuthError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [pending2FA, setPending2FA] = useState<PendingTwoFactor | null>(() => {
    if (
      initialTwoFactorToken &&
      (initialMethod === "totp" || initialMethod === "email_otp")
    ) {
      return {
        token: initialTwoFactorToken,
        method: initialMethod,
        message:
          initialMethod === "totp"
            ? "Enter the 6-digit code from your authenticator app."
            : "We sent a 6-digit verification code to your email.",
      };
    }
    return null;
  });
  const [error, setError] = useState<string | null>(initialOAuthError);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result = await login(email, password);
      if (result.requires_2fa) {
        setPending2FA({
          token: result.two_factor_token,
          method: result.two_factor_method,
          message: result.message,
        });
      } else {
        navigate("/dashboard", { replace: true });
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to sign in right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handle2FASubmit(e: FormEvent) {
    e.preventDefault();
    if (!pending2FA) return;
    setError(null);
    setSubmitting(true);

    try {
      await verify2FA(pending2FA.token, otpCode);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Verification failed. Please try again."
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
              Clarity before
              <br />
              you trade.
            </h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-secondary">
              AI-assisted analysis for manual traders who want the full picture
              — charts, news, and fundamentals in one place.
            </p>
          </div>

          <CandlestickGraphic />
        </div>

        <div className="px-10">
          <div className="rounded-xl border border-subtle bg-surface p-5 shadow-sm dark:shadow-none">
            <p className="text-base font-bold text-emerald-600 dark:text-emerald-400">
              Transparent by design
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Every prediction is permanently logged and explained in plain
              English — decision support only, never financial advice.
            </p>
          </div>
        </div>
      </aside>

      {/* Right Form Panel */}
      <main className="relative flex flex-col justify-center bg-auth-form px-5 py-16 sm:px-10 lg:col-span-7 lg:py-12">
        <div className="mb-8 flex justify-center lg:hidden">
          <Link to="/">
            <CandleMindLogo />
          </Link>
        </div>

        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 text-center">
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {pending2FA ? "Two-Factor Verification" : "Welcome back"}
            </h1>
            <p className="mt-1.5 text-sm text-ink-secondary">
              {pending2FA
                ? pending2FA.message
                : "Log in to continue to CandleMind"}
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-500 dark:text-rose-200">
              {error}
            </div>
          )}

          {pending2FA ? (
            <form onSubmit={handle2FASubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="otp-code"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  6-digit verification code
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoFocus
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="123456"
                  className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-center text-lg tracking-widest text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || otpCode.length !== 6}
                className="w-full rounded-lg bg-brand py-2.5 text-sm font-semibold text-brand-fg transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Verifying..." : "Verify & Log in"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setPending2FA(null);
                  setOtpCode("");
                  setError(null);
                }}
                className="w-full text-center text-xs text-ink-secondary hover:text-ink"
              >
                Back to log in
              </button>
            </form>
          ) : (
            <>
              <form onSubmit={handleLoginSubmit} className="space-y-4">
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
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-brand py-2.5 text-sm font-semibold text-brand-fg transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? "Logging in..." : "Log in"}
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

              <p className="mt-4 text-center text-[11px] text-ink-muted">
                Two-factor authentication may be requested after signing in.
              </p>

              <p className="mt-6 text-center text-xs text-ink-secondary">
                Don&apos;t have an account?{" "}
                <Link
                  to="/signup"
                  className="font-semibold text-brand-text hover:underline"
                >
                  Sign up
                </Link>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
