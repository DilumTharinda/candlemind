import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { CandleFlameIcon, CandleMindLogo } from "../components/CandleMindLogo";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  fetchPasskeyMfaOptions,
  fetchPendingMfaChallenge,
  getGoogleAuthUrl,
  sendMfaLoginEmailOtp,
  type MfaMethod,
} from "../lib/api";
import { getPasskeyAssertion, isPasskeySupported } from "../lib/webauthn";

interface PendingTwoFactor {
  token: string;
  activeMethod: MfaMethod;
  availableMethods: MfaMethod[];
  message: string;
}

const LOGIN_CANDLES = [
  { x: 12, bodyTop: 112, bodyH: 34, wickTop: 92, wickBottom: 158, volH: 40, op: 0.48 },
  { x: 46, bodyTop: 124, bodyH: 26, wickTop: 108, wickBottom: 162, volH: 28, op: 0.65 },
  { x: 80, bodyTop: 92, bodyH: 44, wickTop: 68, wickBottom: 152, volH: 46, op: 0.88 },
  { x: 114, bodyTop: 74, bodyH: 48, wickTop: 50, wickBottom: 138, volH: 32, op: 0.96 },
  { x: 148, bodyTop: 84, bodyH: 38, wickTop: 62, wickBottom: 138, volH: 44, op: 0.92 },
  { x: 182, bodyTop: 98, bodyH: 36, wickTop: 78, wickBottom: 148, volH: 26, op: 0.86 },
  { x: 216, bodyTop: 88, bodyH: 40, wickTop: 66, wickBottom: 144, volH: 36, op: 0.94 },
  { x: 250, bodyTop: 104, bodyH: 34, wickTop: 82, wickBottom: 152, volH: 22, op: 0.88 },
  { x: 284, bodyTop: 120, bodyH: 36, wickTop: 98, wickBottom: 168, volH: 34, op: 0.92 },
  { x: 318, bodyTop: 96, bodyH: 46, wickTop: 72, wickBottom: 156, volH: 42, op: 0.96 },
  { x: 352, bodyTop: 88, bodyH: 40, wickTop: 64, wickBottom: 146, volH: 30, op: 0.92 },
  { x: 386, bodyTop: 68, bodyH: 48, wickTop: 46, wickBottom: 132, volH: 48, op: 1.0 },
  { x: 420, bodyTop: 78, bodyH: 42, wickTop: 56, wickBottom: 138, volH: 36, op: 0.9 },
  { x: 454, bodyTop: 98, bodyH: 32, wickTop: 78, wickBottom: 144, volH: 26, op: 0.72 },
  { x: 488, bodyTop: 92, bodyH: 36, wickTop: 74, wickBottom: 142, volH: 32, op: 0.56 },
  { x: 522, bodyTop: 112, bodyH: 26, wickTop: 94, wickBottom: 150, volH: 20, op: 0.38 },
];

const LOGIN_TRACE =
  "M 18 148 C 72 132, 128 84, 198 112 C 250 132, 278 168, 342 130 C 402 92, 462 72, 540 28";

function methodMessage(method: MfaMethod): string {
  if (method === "passkey") {
    return "Verify with your passkey (fingerprint, Face ID, or security key).";
  }
  if (method === "totp") {
    return "Enter the 6-digit code from your authenticator app.";
  }
  return "Enter the 6-digit verification code sent to your email.";
}

export function LoginPage() {
  const { user, login, verify2FA, verifyPasskey2FA, getMethodLabel } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialMfaFlag = searchParams.get("mfa") === "1";
  const initialOAuthError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [pending2FA, setPending2FA] = useState<PendingTwoFactor | null>(null);
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialOAuthError);
  const [submitting, setSubmitting] = useState(false);

  // Load Google OAuth -> MFA challenge strictly from HttpOnly cookie (zero tokens in URL)
  useEffect(() => {
    if (!initialMfaFlag) return;
    let active = true;
    fetchPendingMfaChallenge()
      .then((res) => {
        if (!active) return;
        const selected = res.selected_method ?? res.two_factor_method;
        setPending2FA({
          token: res.two_factor_token,
          activeMethod: selected,
          availableMethods:
            res.available_methods && res.available_methods.length > 0
              ? res.available_methods
              : [selected],
          message: methodMessage(selected),
        });
        if (selected === "email_otp") setEmailOtpSent(true);
        window.history.replaceState(null, "", "/login");
      })
      .catch(() => {
        if (!active) return;
        setError("Your verification session expired. Please sign in again.");
      });
    return () => {
      active = false;
    };
  }, [initialMfaFlag]);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);

    try {
      const result = await login(email, password);
      if (result.requires_2fa) {
        const selected = result.selected_method ?? result.two_factor_method;
        setPending2FA({
          token: result.two_factor_token,
          activeMethod: selected,
          availableMethods:
            result.available_methods && result.available_methods.length > 0
              ? result.available_methods
              : [selected],
          message: result.message || methodMessage(selected),
        });
        setEmailOtpSent(selected === "email_otp");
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
    if (!pending2FA || pending2FA.activeMethod === "passkey") return;
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);

    try {
      await verify2FA(pending2FA.token, otpCode, pending2FA.activeMethod);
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

  async function handlePasskeyVerify() {
    if (!pending2FA) return;
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const options = await fetchPasskeyMfaOptions(pending2FA.token);
      const assertion = await getPasskeyAssertion(options);
      await verifyPasskey2FA(pending2FA.token, assertion);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Passkey verification failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchMethod(nextMethod: MfaMethod) {
    if (!pending2FA || nextMethod === pending2FA.activeMethod) return;
    setError(null);
    setInfoMsg(null);
    setOtpCode("");
    setPending2FA({
      ...pending2FA,
      activeMethod: nextMethod,
      message: methodMessage(nextMethod),
    });

    if (nextMethod === "email_otp" && !emailOtpSent) {
      setSubmitting(true);
      try {
        const res = await sendMfaLoginEmailOtp(pending2FA.token);
        setEmailOtpSent(true);
        setInfoMsg(res.message);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not send verification code right now."
        );
      } finally {
        setSubmitting(false);
      }
    }
  }

  async function handleResendEmailOtp() {
    if (!pending2FA) return;
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const res = await sendMfaLoginEmailOtp(pending2FA.token);
      setEmailOtpSent(true);
      setInfoMsg(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not resend verification code right now."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const alternateMethods = pending2FA
    ? pending2FA.availableMethods.filter((m) => m !== pending2FA.activeMethod)
    : [];

  return (
    <div className="relative grid min-h-screen grid-cols-1 overflow-x-clip bg-auth-form text-ink lg:grid-cols-12">
      {/* Left Brand Showcase Panel */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-subtle bg-auth-panel py-10 lg:col-span-5 lg:flex">
        <div
          aria-hidden="true"
          className="cm-hero-grid pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="cm-hero-orb-left pointer-events-none absolute -left-16 bottom-6 h-[340px] w-[340px] rounded-full bg-amber-500/[0.11] blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="cm-hero-orb-right pointer-events-none absolute -right-16 top-16 h-[260px] w-[260px] rounded-full bg-orange-400/[0.08] blur-[100px]"
        />

        <div className="relative z-10 px-10">
          <Link to="/">
            <CandleMindLogo />
          </Link>
        </div>

        <div className="relative z-10 my-auto flex flex-col gap-8 pt-10">
          <div className="px-10">
            <h2 className="text-4xl font-extrabold leading-[1.12] tracking-tight text-ink xl:text-[2.65rem]">
              <span className="bg-gradient-to-r from-amber-500 via-amber-600 to-orange-500 bg-clip-text text-transparent dark:from-amber-300 dark:via-amber-400 dark:to-orange-400">
                Clarity
              </span>{" "}
              before
              <br />
              you trade.
            </h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-secondary">
              AI-assisted analysis for manual traders who want the full picture
              — charts, news, and fundamentals in one place.
            </p>
          </div>

          {/* Animated Golden Candlestick Wave + Volume Bars */}
          <div className="px-2 pt-2" aria-hidden="true">
            <svg
              viewBox="0 0 560 228"
              className="h-auto w-full overflow-visible"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient id="cmLoginBody" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FDE68A" />
                  <stop offset="50%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#B45309" stopOpacity="0.72" />
                </linearGradient>
                <linearGradient id="cmLoginVol" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="cmLoginTrace" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0" />
                  <stop offset="22%" stopColor="#FCD34D" stopOpacity="0.75" />
                  <stop offset="75%" stopColor="#FBBF24" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                </linearGradient>
                <filter
                  id="cmLoginGlow"
                  x="-45%"
                  y="-45%"
                  width="190%"
                  height="190%"
                >
                  <feGaussianBlur stdDeviation="3.8" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {LOGIN_CANDLES.map((c) => (
                <rect
                  key={`vol-${c.x}`}
                  x={c.x}
                  y={224 - c.volH}
                  width="20"
                  height={c.volH}
                  rx="2.5"
                  fill="url(#cmLoginVol)"
                />
              ))}

              <path
                d={LOGIN_TRACE}
                stroke="url(#cmLoginTrace)"
                strokeWidth="1.5"
                strokeDasharray="4 6"
                strokeLinecap="round"
                className="cm-trace-dash"
              />

              {LOGIN_CANDLES.map((c, idx) => (
                <g
                  key={c.x}
                  className="cm-candle-float"
                  style={{ animationDelay: `${idx * 130}ms` }}
                >
                  <g opacity={c.op} filter="url(#cmLoginGlow)">
                    <line
                      x1={c.x + 10}
                      y1={c.wickTop}
                      x2={c.x + 10}
                      y2={c.wickBottom}
                      stroke="#FDE68A"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeOpacity="0.85"
                    />
                    <rect
                      x={c.x}
                      y={c.bodyTop}
                      width="20"
                      height={c.bodyH}
                      rx="3.5"
                      fill="url(#cmLoginBody)"
                      stroke="#FEF3C7"
                      strokeWidth="0.85"
                      strokeOpacity="0.55"
                    />
                  </g>
                </g>
              ))}

              <circle cx="156" cy="52" r="2" fill="#FDE68A" opacity="0.7" />
              <circle cx="308" cy="60" r="1.5" fill="#FCD34D" opacity="0.65" />
              <circle cx="468" cy="40" r="1.8" fill="#FDE68A" opacity="0.55" />
            </svg>
          </div>
        </div>

        <div className="relative z-10 h-4" />
      </aside>

      {/* Right Glassmorphic Form Panel */}
      <main className="relative flex flex-col justify-center overflow-hidden bg-auth-form px-4 py-12 sm:px-8 lg:col-span-7">
        <div
          aria-hidden="true"
          className="cm-hero-grid pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="cm-hero-orb-center pointer-events-none absolute left-1/2 top-1/2 h-[220px] w-[260px] rounded-full bg-amber-500/[0.04] blur-[80px] sm:h-[420px] sm:w-[480px] sm:bg-amber-500/[0.09] sm:blur-[120px]"
        />

        <div className="relative z-10 mb-7 flex items-center justify-between lg:absolute lg:right-8 lg:top-8 lg:mb-0 lg:justify-end">
          <Link to="/" className="lg:hidden">
            <CandleMindLogo />
          </Link>
          <Link
            to="/live-chart"
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface/80 px-3 py-1.5 text-xs font-semibold text-ink backdrop-blur-sm transition hover:border-brand/60 hover:text-brand-text sm:px-3.5 sm:py-2"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-brand-text"
            >
              <path d="M3 17l6-6 4 4 8-8" />
              <path d="M17 7h4v4" />
            </svg>
            <span>Live Chart</span>
          </Link>
        </div>

        <div className="tr-fade-up relative z-10 mx-auto w-full max-w-[400px] rounded-2xl border border-subtle bg-surface/80 p-6 shadow-[0_20px_50px_rgba(0,0,0,0.22)] backdrop-blur-xl sm:p-8 dark:border-white/10 dark:bg-surface/75 dark:shadow-[0_24px_64px_rgba(0,0,0,0.52)]">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex justify-center">
              <CandleFlameIcon width={28} height={34} />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {pending2FA ? "Multi-Factor Verification" : "Welcome back"}
            </h1>
            <p className="mt-1.5 text-sm text-ink-secondary">
              {pending2FA
                ? pending2FA.message
                : "Log in to continue to CandleMind"}
            </p>
            {pending2FA && (
              <span className="mt-2 inline-flex items-center rounded-full border border-brand/40 bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand-text">
                {getMethodLabel(pending2FA.activeMethod)}
              </span>
            )}
          </div>

          {infoMsg && (
            <div className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {infoMsg}
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-500 dark:text-rose-200">
              {error}
            </div>
          )}

          {pending2FA ? (
            <div className="space-y-4">
              {pending2FA.activeMethod === "passkey" ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={submitting || !isPasskeySupported()}
                    onClick={() => void handlePasskeyVerify()}
                    className="cm-gold-btn w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
                  >
                    {submitting
                      ? "Waiting for passkey..."
                      : "Verify with Passkey"}
                  </button>
                  {!isPasskeySupported() && (
                    <p className="text-center text-xs text-amber-500">
                      Passkeys are not supported in this browser. Choose another
                      method below.
                    </p>
                  )}
                </div>
              ) : (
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
                      className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-center text-lg tracking-widest text-ink placeholder-ink-muted transition focus:border-brand focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || otpCode.length !== 6}
                    className="cm-gold-btn w-full rounded-xl py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting ? "Verifying..." : "Verify & Log in"}
                  </button>

                  {pending2FA.activeMethod === "email_otp" && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleResendEmailOtp()}
                      className="w-full text-center text-xs font-medium text-brand-text hover:underline"
                    >
                      Resend email code
                    </button>
                  )}
                </form>
              )}

              {alternateMethods.length > 0 && (
                <div className="space-y-2 border-t border-subtle pt-3">
                  <p className="text-center text-[11px] font-medium text-ink-muted">
                    Use another verification method
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {alternateMethods.map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSwitchMethod(m)}
                        className="rounded-lg border border-subtle bg-surface-muted/40 px-3 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/60 hover:text-ink"
                      >
                        {getMethodLabel(m)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setPending2FA(null);
                  setOtpCode("");
                  setError(null);
                  setInfoMsg(null);
                }}
                className="w-full text-center text-xs text-ink-secondary hover:text-ink"
              >
                Back to log in
              </button>
            </div>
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
                    className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted transition focus:border-brand focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="password"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Password
                    </label>
                    <Link
                      to="/forgot-password"
                      className="text-xs font-medium text-brand-text hover:underline"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full rounded-xl border border-subtle bg-surface-muted/45 py-2.5 pl-3.5 pr-10 text-sm text-ink placeholder-ink-muted transition focus:border-brand focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-muted transition hover:text-ink"
                    >
                      {showPassword ? (
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="cm-gold-btn mt-1 w-full rounded-xl py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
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
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-subtle bg-surface-muted/50 py-2.5 text-sm font-medium text-ink transition hover:border-brand/50 hover:bg-surface-muted"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 5.04c1.66 0 3.16.57 4.34 1.7l3.25-3.25C17.63 1.66 15.06.5 12 .5 7.39.5 3.4 3.14 1.46 6.99l3.79 2.94C6.15 7.17 8.83 5.04 12 5.04z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.48-1.12 2.74-2.38 3.58l3.67 2.85c2.15-1.98 3.75-4.9 3.75-8.46z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.25 14.07a7.17 7.17 0 0 1 0-4.14L1.46 6.99a11.49 11.49 0 0 0 0 10.02l3.79-2.94z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23.5c3.06 0 5.63-1.01 7.5-2.77l-3.67-2.85c-1.01.68-2.31 1.08-3.83 1.08-3.17 0-5.85-2.13-6.75-4.89l-3.79 2.94C3.4 20.86 7.39 23.5 12 23.5z"
                  />
                </svg>
                Continue with Google
              </a>

              <p className="mt-6 text-center text-xs text-ink-secondary">
                Don&apos;t have an account?{" "}
                <Link
                  to="/signup"
                  className="font-semibold text-brand-text hover:underline"
                >
                  Sign up
                </Link>
              </p>

              <p className="mt-2.5 text-center text-[11px] text-ink-muted">
                Protected with HttpOnly sessions &amp; multi-factor authentication.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
