import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import { CandleFlameIcon, CandleMindLogo } from "../components/CandleMindLogo";
import {
  ApiError,
  forgotPasswordRequest,
  resetPasswordRequest,
} from "../lib/api";

function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw)) score += 1;
  if (/[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 2) return { score, label: "Weak", color: "bg-rose-500" };
  if (score === 3) return { score, label: "Fair", color: "bg-amber-500" };
  if (score === 4) return { score, label: "Strong", color: "bg-emerald-500" };
  return { score, label: "Very Strong", color: "bg-emerald-400" };
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<"request" | "reset" | "done">("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const strength = getPasswordStrength(newPassword);

  async function handleRequestCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const res = await forgotPasswordRequest(email);
      setStatus(res.message);
      setStep("reset");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to send reset code right now. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await resetPasswordRequest({
        email,
        code,
        new_password: newPassword,
      });
      setStatus(res.message);
      setStep("done");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to reset password. Please check your code and try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-x-clip bg-auth-form px-4 py-12 text-ink">
      <div
        aria-hidden="true"
        className="cm-hero-grid pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="cm-hero-orb-center pointer-events-none absolute left-1/2 top-1/2 h-[320px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500/[0.08] blur-[110px]"
      />

      <div className="relative z-10 mb-6">
        <Link to="/">
          <CandleMindLogo />
        </Link>
      </div>

      <div className="tr-fade-up relative z-10 w-full max-w-[420px] rounded-2xl border border-subtle bg-surface/85 p-6 shadow-[0_20px_50px_rgba(0,0,0,0.22)] backdrop-blur-xl sm:p-8 dark:border-white/10 dark:bg-surface/75">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex justify-center">
            <CandleFlameIcon width={26} height={32} />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-ink">
            {step === "request"
              ? "Reset your password"
              : step === "reset"
                ? "Enter reset code"
                : "Password updated"}
          </h1>
          <p className="mt-1.5 text-xs text-ink-secondary">
            {step === "request"
              ? "Enter your account email and we'll send a 6-digit reset code."
              : step === "reset"
                ? `We sent a 6-digit code to ${email} (expires in 15 minutes).`
                : "Your password has been reset and previous sessions were signed out."}
          </p>
        </div>

        {status && (
          <div className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            {status}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500 dark:text-rose-200">
            {error}
          </div>
        )}

        {step === "request" && (
          <form onSubmit={handleRequestCode} className="space-y-4">
            <div>
              <label
                htmlFor="reset-email"
                className="block text-xs font-medium text-ink-secondary"
              >
                Email address
              </label>
              <input
                id="reset-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="cm-gold-btn w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
            >
              {busy ? "Sending code..." : "Send Reset Code"}
            </button>

            <p className="text-center text-xs text-ink-secondary">
              Remember your password?{" "}
              <Link to="/login" className="font-semibold text-brand-text hover:underline">
                Back to Log in
              </Link>
            </p>
          </form>
        )}

        {step === "reset" && (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label
                htmlFor="reset-code"
                className="block text-xs font-medium text-ink-secondary"
              >
                6-digit reset code
              </label>
              <input
                id="reset-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                autoFocus
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="123456"
                className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-center text-lg tracking-widest text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-medium text-ink-secondary"
              >
                New password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="new-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars, upper, lower & number"
                  className="w-full rounded-xl border border-subtle bg-surface-muted/45 py-2.5 pl-3.5 pr-10 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute inset-y-0 right-0 px-3 text-[11px] font-semibold text-ink-muted hover:text-ink"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {newPassword && (
                <div className="mt-2 space-y-1">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className={`h-1 flex-1 rounded-full ${
                          i <= strength.score ? strength.color : "bg-surface-muted"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Strength: <span className="font-semibold text-ink-secondary">{strength.label}</span>
                  </p>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-medium text-ink-secondary"
              >
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="cm-gold-btn w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
            >
              {busy ? "Resetting password..." : "Reset Password"}
            </button>

            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  try {
                    const res = await forgotPasswordRequest(email);
                    setStatus(res.message);
                  } catch {
                    setError("Could not resend code right now.");
                  } finally {
                    setBusy(false);
                  }
                }}
                className="hover:text-brand-text hover:underline"
              >
                Resend code
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("request");
                  setCode("");
                  setError(null);
                }}
                className="hover:text-ink"
              >
                Change email
              </button>
            </div>
          </form>
        )}

        {step === "done" && (
          <button
            type="button"
            onClick={() => navigate("/login", { replace: true })}
            className="cm-gold-btn w-full rounded-xl py-2.5 text-sm font-bold"
          >
            Continue to Log in
          </button>
        )}
      </div>
    </div>
  );
}
