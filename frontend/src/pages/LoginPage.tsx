import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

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
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-8 shadow-lg">
        <div className="mb-6">
          <Link
            to="/"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400"
          >
            CandleMind
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-white">
            {pending2FA ? "Two-Factor Verification" : "Sign in"}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {pending2FA
              ? pending2FA.message
              : "Enter your email and password or continue with Google."}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
            {error}
          </div>
        )}

        {pending2FA ? (
          <form onSubmit={handle2FASubmit} className="space-y-4">
            <div>
              <label
                htmlFor="otp-code"
                className="block text-sm font-medium text-slate-300"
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
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-center text-lg tracking-widest text-white placeholder-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || otpCode.length !== 6}
              className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Verifying..." : "Verify & Sign In"}
            </button>

            <button
              type="button"
              onClick={() => {
                setPending2FA(null);
                setOtpCode("");
                setError(null);
              }}
              className="w-full text-center text-xs text-slate-400 hover:text-slate-200"
            >
              Back to sign in
            </button>
          </form>
        ) : (
          <>
            <a
              href={getGoogleAuthUrl()}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-950 py-2.5 text-sm font-semibold text-white transition hover:border-slate-500 hover:bg-slate-900"
            >
              Continue with Google
            </a>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-800" />
              <span className="text-xs uppercase text-slate-500">or</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-slate-300"
                >
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-slate-300"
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
                  placeholder="Enter your password"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Signing in..." : "Sign In"}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-400">
              New to CandleMind?{" "}
              <Link
                to="/signup"
                className="font-medium text-emerald-400 hover:text-emerald-300"
              >
                Create an account
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
