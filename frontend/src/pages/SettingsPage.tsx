import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";

import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  type Enable2FAResponse,
  confirmTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
} from "../lib/api";

export function SettingsPage() {
  const { user, accessToken, setUserProfile } = useAuth();

  const [setupState, setSetupState] = useState<Enable2FAResponse | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [disableEmailSent, setDisableEmailSent] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleStartSetup(method: "totp" | "email_otp") {
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);
    setConfirmCode("");
    setBusy(true);

    try {
      const result = await enableTwoFactor(accessToken, method);
      setSetupState(result);
      setStatusMessage(result.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not start 2FA setup. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSetup(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !setupState) return;
    setError(null);
    setBusy(true);

    try {
      const result = await confirmTwoFactor(
        accessToken,
        setupState.method,
        confirmCode
      );
      setUserProfile(result.user);
      setSetupState(null);
      setConfirmCode("");
      setStatusMessage(result.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Verification failed. Please check the 6-digit code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestDisableEmail() {
    if (!accessToken) return;
    setError(null);
    setBusy(true);
    try {
      const res = await disableTwoFactor(accessToken, {
        send_email_code: true,
      });
      setDisableEmailSent(true);
      setStatusMessage(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to send confirmation code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2FA(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    setBusy(true);

    try {
      const res = await disableTwoFactor(accessToken, { code: disableCode });
      if (res.user) {
        setUserProfile(res.user);
      }
      setDisableCode("");
      setDisableEmailSent(false);
      setStatusMessage(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not disable 2FA. Please verify your code."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link
            to="/dashboard"
            className="text-lg font-bold tracking-tight text-white"
          >
            CandleMind
          </Link>
          <Link
            to="/dashboard"
            className="text-sm font-medium text-slate-300 hover:text-emerald-300"
          >
            Back to Dashboard
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-6 py-10">
        <h1 className="text-2xl font-bold text-white">Security Settings</h1>
        <p className="mt-1 text-sm text-slate-400">
          Protect your account with Two-Factor Authentication. Enabling 2FA is
          required before you can link a read-only exchange API key.
        </p>

        {error && (
          <div className="mt-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="mt-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {statusMessage}
          </div>
        )}

        <section className="mt-6 rounded-xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">
                Two-Factor Authentication (2FA)
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Current status:{" "}
                {user?.two_factor_enabled ? (
                  <span className="font-semibold text-emerald-400">
                    Enabled (
                    {user.two_factor_method === "totp"
                      ? "Authenticator App"
                      : "Email OTP"}
                    )
                  </span>
                ) : (
                  <span className="font-semibold text-amber-300">Disabled</span>
                )}
              </p>
            </div>
          </div>

          {!user?.two_factor_enabled ? (
            <div className="mt-6">
              {!setupState ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                    <h3 className="text-sm font-semibold text-white">
                      Authenticator App (TOTP)
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Use Google Authenticator, Authy, or any 6-digit TOTP app.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartSetup("totp")}
                      className="mt-4 w-full rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                    >
                      Set up Authenticator App
                    </button>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                    <h3 className="text-sm font-semibold text-white">
                      Email Verification Code
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Receive a one-time 6-digit code at {user?.email} when
                      signing in.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartSetup("email_otp")}
                      className="mt-4 w-full rounded-lg border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-white transition hover:border-slate-500 disabled:opacity-60"
                    >
                      Set up Email OTP
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirmSetup} className="space-y-4">
                  {setupState.method === "totp" && (
                    <div className="flex flex-col items-center gap-4 rounded-lg border border-slate-800 bg-slate-950 p-5">
                      <div className="rounded-lg bg-white p-3">
                        <QRCodeSVG value={setupState.otpauth_uri} size={160} />
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-slate-400">
                          Can&apos;t scan? Enter this setup key manually:
                        </p>
                        <code className="mt-1 inline-block rounded bg-slate-900 px-3 py-1 text-xs font-mono text-emerald-300">
                          {setupState.manual_secret}
                        </code>
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="confirm-2fa-code"
                      className="block text-sm font-medium text-slate-300"
                    >
                      Enter 6-digit verification code to confirm
                    </label>
                    <input
                      id="confirm-2fa-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={confirmCode}
                      onChange={(e) =>
                        setConfirmCode(
                          e.target.value.replace(/\D/g, "").slice(0, 6)
                        )
                      }
                      placeholder="123456"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-center text-lg tracking-widest text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="submit"
                      disabled={busy || confirmCode.length !== 6}
                      className="flex-1 rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                    >
                      {busy ? "Confirming..." : "Confirm & Enable 2FA"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSetupState(null);
                        setConfirmCode("");
                        setError(null);
                      }}
                      className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:border-slate-500"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleDisable2FA} className="mt-6 space-y-4">
              {user.two_factor_method === "email_otp" && !disableEmailSent && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRequestDisableEmail}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500"
                >
                  Send Email Code to Disable 2FA
                </button>
              )}

              {(user.two_factor_method === "totp" || disableEmailSent) && (
                <>
                  <div>
                    <label
                      htmlFor="disable-2fa-code"
                      className="block text-sm font-medium text-slate-300"
                    >
                      Enter 6-digit code to disable 2FA
                    </label>
                    <input
                      id="disable-2fa-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={disableCode}
                      onChange={(e) =>
                        setDisableCode(
                          e.target.value.replace(/\D/g, "").slice(0, 6)
                        )
                      }
                      placeholder="123456"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-center text-lg tracking-widest text-white focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || disableCode.length !== 6}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-60"
                  >
                    {busy ? "Disabling..." : "Disable Two-Factor Auth"}
                  </button>
                </>
              )}
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
