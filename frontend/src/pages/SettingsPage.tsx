import { useEffect, useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";

import { AppShell } from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import {
  ApiError,
  type AiModelOption,
  type Enable2FAResponse,
  confirmTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
  updateUserPreferences,
} from "../lib/api";

const FALLBACK_AI_MODELS: AiModelOption[] = [
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Free-Tier Recommended",
    speed: "Fastest",
    description:
      "Default model. Low latency and ideal for free-tier quotas with crisp plain-English synthesis.",
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    provider: "Google Gemini",
    tier: "Balanced",
    speed: "Balanced",
    description:
      "Deeper multi-factor reasoning for complex setups and nuanced chat challenges.",
  },
  {
    id: "gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Lightweight",
    speed: "Fastest",
    description:
      "Ultra-lightweight fallback model when you prefer minimal token overhead.",
  },
  {
    id: "gemini-2.0-flash",
    name: "Gemini 2.0 Flash",
    provider: "Google Gemini",
    tier: "Legacy",
    speed: "Fast",
    description:
      "Legacy fast model kept available for compatibility and automatic fallback.",
  },
];

export function SettingsPage() {
  const { user, accessToken, setUserProfile } = useAuth();
  const { theme, setTheme } = useTheme();

  const [setupState, setSetupState] = useState<Enable2FAResponse | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [disableEmailSent, setDisableEmailSent] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const availableModels =
    user?.available_models && user.available_models.length > 0
      ? user.available_models
      : FALLBACK_AI_MODELS;
  const [selectedModel, setSelectedModel] = useState<string>(
    user?.preferred_ai_model || "gemini-3.5-flash-lite"
  );
  const [defaultMinRr, setDefaultMinRr] = useState<number>(
    user?.default_min_rr ?? 1.5
  );
  const [aiSaving, setAiSaving] = useState(false);

  useEffect(() => {
    if (user?.preferred_ai_model) setSelectedModel(user.preferred_ai_model);
    if (typeof user?.default_min_rr === "number") {
      setDefaultMinRr(user.default_min_rr);
    }
  }, [user?.preferred_ai_model, user?.default_min_rr]);

  async function handleSaveAiPreferences() {
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);
    setAiSaving(true);
    try {
      const updated = await updateUserPreferences(accessToken, {
        preferred_ai_model: selectedModel,
        default_min_rr: defaultMinRr,
      });
      setUserProfile(updated);
      setStatusMessage(
        `AI preferences saved (${updated.preferred_ai_model ?? selectedModel} · Min R:R ${updated.default_min_rr ?? defaultMinRr}:1).`
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not save AI preferences. Please try again."
      );
    } finally {
      setAiSaving(false);
    }
  }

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
    <AppShell title="Settings">
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            Security &amp; Appearance
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage Two-Factor Authentication and your preferred color theme.
            Enabling 2FA is required before linking a read-only exchange API
            key.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-500 dark:text-rose-200">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-600 dark:text-emerald-200">
            {statusMessage}
          </div>
        )}

        {/* Appearance Card */}
        <section className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none">
          <h2 className="text-base font-semibold text-ink">Appearance</h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Choose Dark or Light mode. Your preference applies across charts and
            all screens.
          </p>
          <div className="mt-4 inline-flex rounded-lg border border-subtle bg-surface-muted p-1">
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`rounded-md px-4 py-1.5 text-xs font-semibold transition ${
                theme === "dark"
                  ? "bg-brand text-brand-fg shadow-sm"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Dark Mode
            </button>
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`rounded-md px-4 py-1.5 text-xs font-semibold transition ${
                theme === "light"
                  ? "bg-brand text-brand-fg shadow-sm"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Light Mode
            </button>
          </div>
        </section>

        {/* AI Model & Risk Preferences Card (FR-22, FR-15) */}
        <section className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">
                AI Model &amp; Risk Preferences
              </h2>
              <p className="mt-1 text-xs text-ink-secondary">
                Choose the active Gemini model used for predictions, chat
                follow-ups, and Screener &ldquo;Why Not?&rdquo; explanations
                (FR-22). Only one model runs per analysis.
              </p>
            </div>
            <span className="rounded-full border border-brand/40 bg-brand/10 px-2.5 py-0.5 text-[10px] font-semibold text-brand-text">
              Active: {selectedModel}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {availableModels.map((model) => {
              const isSelected = selectedModel === model.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => setSelectedModel(model.id)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-brand bg-brand/10 ring-1 ring-brand/40"
                      : "border-subtle bg-surface-muted/40 hover:border-brand/40"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-bold text-ink">
                      {model.name}
                    </span>
                    <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
                      {model.speed}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-brand-text">
                    {model.tier}
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-secondary">
                    {model.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
            <div>
              <p className="text-xs font-semibold text-ink">
                Default Minimum Risk/Reward (FR-15)
              </p>
              <p className="text-[11px] text-ink-secondary">
                Setups below this ratio are automatically marked as No Trade.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {[1.5, 2.0, 2.5, 3.0].map((rr) => (
                <button
                  key={rr}
                  type="button"
                  onClick={() => setDefaultMinRr(rr)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                    defaultMinRr === rr
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {rr}:1
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={aiSaving}
              onClick={handleSaveAiPreferences}
              className="rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
            >
              {aiSaving ? "Saving..." : "Save AI Preferences"}
            </button>
          </div>
        </section>

        {/* 2FA Security Card */}
        <section className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">
                Two-Factor Authentication (2FA)
              </h2>
              <p className="mt-1 text-xs text-ink-secondary">
                Current status:{" "}
                {user?.two_factor_enabled ? (
                  <span className="font-semibold text-emerald-500">
                    Enabled (
                    {user.two_factor_method === "totp"
                      ? "Authenticator App"
                      : "Email OTP"}
                    )
                  </span>
                ) : (
                  <span className="font-semibold text-brand">Disabled</span>
                )}
              </p>
            </div>
          </div>

          {!user?.two_factor_enabled ? (
            <div className="mt-6">
              {!setupState ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-subtle bg-surface-muted/50 p-4">
                    <h3 className="text-sm font-semibold text-ink">
                      Authenticator App (TOTP)
                    </h3>
                    <p className="mt-1 text-xs text-ink-secondary">
                      Use Google Authenticator, Authy, or any 6-digit TOTP app.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartSetup("totp")}
                      className="mt-4 w-full rounded-lg bg-brand py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
                    >
                      Set up Authenticator App
                    </button>
                  </div>

                  <div className="rounded-lg border border-subtle bg-surface-muted/50 p-4">
                    <h3 className="text-sm font-semibold text-ink">
                      Email Verification Code
                    </h3>
                    <p className="mt-1 text-xs text-ink-secondary">
                      Receive a one-time 6-digit code at {user?.email} when
                      signing in.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartSetup("email_otp")}
                      className="mt-4 w-full rounded-lg border border-subtle bg-surface py-2 text-xs font-semibold text-ink transition hover:border-brand/60 disabled:opacity-60"
                    >
                      Set up Email OTP
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirmSetup} className="space-y-4">
                  {setupState.method === "totp" && (
                    <div className="flex flex-col items-center gap-4 rounded-lg border border-subtle bg-surface-muted/50 p-5">
                      <div className="rounded-lg bg-white p-3 shadow-sm">
                        <QRCodeSVG value={setupState.otpauth_uri} size={160} />
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-ink-secondary">
                          Can&apos;t scan? Enter this setup key manually:
                        </p>
                        <code className="mt-1 inline-block rounded border border-subtle bg-surface px-3 py-1 font-mono text-xs text-brand">
                          {setupState.manual_secret}
                        </code>
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="confirm-2fa-code"
                      className="block text-xs font-medium text-ink-secondary"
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
                      className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-center text-lg tracking-widest text-ink focus:border-brand focus:outline-none"
                    />
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="submit"
                      disabled={busy || confirmCode.length !== 6}
                      className="flex-1 rounded-lg bg-brand py-2.5 text-sm font-semibold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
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
                      className="rounded-lg border border-subtle bg-surface px-4 py-2.5 text-sm text-ink-secondary hover:text-ink"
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
                  className="rounded-lg border border-subtle bg-surface-muted px-4 py-2 text-xs font-semibold text-ink hover:border-brand/60"
                >
                  Send Email Code to Disable 2FA
                </button>
              )}

              {(user.two_factor_method === "totp" || disableEmailSent) && (
                <>
                  <div>
                    <label
                      htmlFor="disable-2fa-code"
                      className="block text-xs font-medium text-ink-secondary"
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
                      className="mt-1.5 w-full rounded-lg border border-subtle bg-surface px-3.5 py-2.5 text-center text-lg tracking-widest text-ink focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || disableCode.length !== 6}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/25 disabled:opacity-60 dark:text-rose-200"
                  >
                    {busy ? "Disabling..." : "Disable Two-Factor Auth"}
                  </button>
                </>
              )}
            </form>
          )}
        </section>
      </div>
    </AppShell>
  );
}
