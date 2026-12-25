import { useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";

import { useAuth } from "../../../context/AuthContext";
import {
  ApiError,
  confirmTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
  type Enable2FAResponse,
} from "../../../lib/api";

interface SecurityTabProps {
  onStatus: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}

export function SecurityTab({ onStatus, onError }: SecurityTabProps) {
  const { user, accessToken, setUserProfile } = useAuth();
  const [setupState, setSetupState] = useState<Enable2FAResponse | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [disableEmailSent, setDisableEmailSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleStartSetup(method: "totp" | "email_otp") {
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setConfirmCode("");
    setBusy(true);
    try {
      const result = await enableTwoFactor(accessToken, method);
      setSetupState(result);
      onStatus(result.message);
    } catch (err) {
      onError(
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
    onError(null);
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
      onStatus(result.message);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Verification failed. Please check the 6-digit code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2FA(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setBusy(true);
    try {
      const sendEmailFirst =
        user?.two_factor_method === "email_otp" && !disableEmailSent;
      const result = await disableTwoFactor(
        accessToken,
        sendEmailFirst
          ? { send_email_code: true }
          : { code: disableCode.trim() }
      );
      if (result.code_sent) {
        setDisableEmailSent(true);
        onStatus(result.message);
      } else if (result.user) {
        setUserProfile(result.user);
        setDisableCode("");
        setDisableEmailSent(false);
        onStatus(result.message);
      }
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Could not disable 2FA. Please verify your code."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Account &amp; Two-Factor Security
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Manage your CandleMind account credentials and 2FA
                        protection.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Email Address
                        </p>
                        <p className="mt-1 truncate text-sm font-semibold text-ink">
                          {user?.email ?? "—"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Sign-in Provider &amp; 2FA
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold capitalize text-ink">
                            {user?.auth_provider ?? "email"}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              user?.two_factor_enabled
                                ? "bg-emerald-500/15 text-emerald-500"
                                : "bg-amber-500/15 text-amber-500"
                            }`}
                          >
                            {user?.two_factor_enabled
                              ? `2FA Active (${user.two_factor_method === "totp" ? "App" : "Email"})`
                              : "2FA Off"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 2FA Setup / Disable Flow */}
                    {!user?.two_factor_enabled ? (
                      <div className="space-y-4 rounded-xl border border-subtle bg-surface-muted/20 p-4">
                        <p className="text-xs text-ink-secondary">
                          Protect your account with an Authenticator App (Google
                          Authenticator / Authy) or Email OTP codes.
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:gap-2.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleStartSetup("totp")}
                            className="w-full rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg hover:bg-brand-hover disabled:opacity-60 sm:w-auto"
                          >
                            Setup Authenticator App
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleStartSetup("email_otp")}
                            className="w-full rounded-lg border border-subtle bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-brand/50 disabled:opacity-60 sm:w-auto"
                          >
                            Setup Email OTP
                          </button>
                        </div>

                        {setupState && (
                          <form
                            onSubmit={handleConfirmSetup}
                            className="space-y-3 border-t border-subtle pt-4"
                          >
                            {setupState.method === "totp" && (
                              <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-center sm:text-left">
                                <div className="rounded-xl bg-white p-3">
                                  <QRCodeSVG
                                    value={setupState.otpauth_uri}
                                    size={140}
                                  />
                                </div>
                                <div className="space-y-1 text-xs text-ink-secondary">
                                  <p className="font-semibold text-ink">
                                    Scan with your authenticator app
                                  </p>
                                  {setupState.manual_secret && (
                                    <p className="font-mono text-[11px] break-all">
                                      Manual key: {setupState.manual_secret}
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={confirmCode}
                                onChange={(e) => setConfirmCode(e.target.value)}
                                placeholder="Enter 6-digit verification code"
                                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none sm:w-56"
                              />
                              <button
                                type="submit"
                                disabled={busy || confirmCode.trim().length < 6}
                                className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60 sm:w-auto"
                              >
                                {busy ? "Verifying..." : "Confirm & Enable 2FA"}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ) : (
                      <form
                        onSubmit={handleDisable2FA}
                        className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4"
                      >
                        <p className="text-xs text-ink-secondary">
                          {user.two_factor_method === "email_otp" &&
                          !disableEmailSent
                            ? "Click below to send a verification code to your email before disabling 2FA."
                            : "Enter a current 6-digit code to disable two-factor authentication."}
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          {(user.two_factor_method === "totp" ||
                            disableEmailSent) && (
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={disableCode}
                              onChange={(e) => setDisableCode(e.target.value)}
                              placeholder="6-digit code"
                              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none sm:w-48"
                            />
                          )}
                          <button
                            type="submit"
                            disabled={busy}
                            className="w-full rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-500 hover:bg-rose-500/25 disabled:opacity-60 sm:w-auto"
                          >
                            {busy
                              ? "Processing..."
                              : user.two_factor_method === "email_otp" &&
                                  !disableEmailSent
                                ? "Send Disable Code"
                                : "Disable 2FA"}
                          </button>
                        </div>
                      </form>
                    )}
                  </section>

  );
}
