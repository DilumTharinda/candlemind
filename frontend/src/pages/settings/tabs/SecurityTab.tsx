import { useEffect, useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";

import { useAuth } from "../../../context/AuthContext";
import {
  ApiError,
  changePasswordRequest,
  confirmTwoFactor,
  deletePasskey,
  disableTwoFactor,
  enableTwoFactor,
  fetchPasskeyRegisterOptions,
  listPasskeys,
  sendChangePasswordCode,
  updateMfaPreference,
  verifyPasskeyRegister,
  type Enable2FAResponse,
  type MfaMethod,
  type MfaPreference,
  type PasskeyItem,
} from "../../../lib/api";
import { createPasskeyCredential, isPasskeySupported } from "../../../lib/webauthn";

interface SecurityTabProps {
  onStatus: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}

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

export function SecurityTab({ onStatus, onError }: SecurityTabProps) {
  const { user, accessToken, setUserProfile, applySession } = useAuth();

  // Password management state
  const [currentPassword, setCurrentPassword] = useState("");
  const [pwEmailCode, setPwEmailCode] = useState("");
  const [pwCodeSent, setPwCodeSent] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  // Multi-MFA state
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [passkeyLabel, setPasskeyLabel] = useState("");
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const [setupState, setSetupState] = useState<Enable2FAResponse | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disablingMethod, setDisablingMethod] = useState<"totp" | "email_otp" | null>(null);
  const [disableCode, setDisableCode] = useState("");
  const [disableEmailSent, setDisableEmailSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const enabledMethods: MfaMethod[] = user?.mfa_methods?.length
    ? user.mfa_methods
    : user?.two_factor_enabled && user.two_factor_method
      ? [user.two_factor_method]
      : [];
  const preferredMethod: MfaPreference = user?.mfa_preferred_method ?? "auto";
  const hasTotp = enabledMethods.includes("totp");
  const hasEmailOtp = enabledMethods.includes("email_otp");
  const hasPasskey = enabledMethods.includes("passkey") || passkeys.length > 0;
  const hasPassword = user?.has_password ?? user?.auth_provider !== "google";
  const strength = getPasswordStrength(newPassword);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    listPasskeys(accessToken)
      .then((res) => {
        if (active) setPasskeys(res.passkeys);
      })
      .catch(() => {
        // Non-fatal if migration 0010 is pending
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  async function handleSendPasswordCode() {
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setPwBusy(true);
    try {
      const res = await sendChangePasswordCode(accessToken);
      setPwCodeSent(true);
      onStatus(res.message);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Could not send verification code right now."
      );
    } finally {
      setPwBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    if (newPassword !== confirmPassword) {
      onError("New passwords do not match.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await changePasswordRequest(
        accessToken,
        hasPassword
          ? { current_password: currentPassword, new_password: newPassword }
          : { email_code: pwEmailCode, new_password: newPassword }
      );
      applySession(res);
      setCurrentPassword("");
      setPwEmailCode("");
      setPwCodeSent(false);
      setNewPassword("");
      setConfirmPassword("");
      onStatus(res.message);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Could not update password. Please try again."
      );
    } finally {
      setPwBusy(false);
    }
  }

  async function handleAddPasskey() {
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setPasskeyBusy(true);
    try {
      const options = await fetchPasskeyRegisterOptions(accessToken);
      const reg = await createPasskeyCredential(options);
      const res = await verifyPasskeyRegister(accessToken, {
        ...reg,
        device_name: passkeyLabel.trim() || "This Device",
      });
      setPasskeys((prev) => [res.passkey, ...prev]);
      setUserProfile(res.user);
      setPasskeyLabel("");
      onStatus(res.message);
    } catch (err) {
      onError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Could not register passkey."
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleRemovePasskey(id: string) {
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setPasskeyBusy(true);
    try {
      const res = await deletePasskey(accessToken, id);
      setPasskeys((prev) => prev.filter((p) => p.id !== id));
      setUserProfile(res.user);
      onStatus(res.message);
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Could not remove passkey."
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleStartSetup(method: "totp" | "email_otp") {
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setConfirmCode("");
    setDisablingMethod(null);
    setBusy(true);
    try {
      const result = await enableTwoFactor(accessToken, method);
      setSetupState(result);
      onStatus(result.message);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Could not start MFA setup. Please try again."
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

  async function handleDisableMethod(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !disablingMethod) return;
    onError(null);
    onStatus(null);
    setBusy(true);
    try {
      const sendEmailFirst =
        disablingMethod === "email_otp" && !disableEmailSent;
      const result = await disableTwoFactor(
        accessToken,
        sendEmailFirst
          ? { method: disablingMethod, send_email_code: true }
          : { method: disablingMethod, code: disableCode.trim() }
      );
      if (result.code_sent) {
        setDisableEmailSent(true);
        onStatus(result.message);
      } else if (result.user) {
        setUserProfile(result.user);
        setDisableCode("");
        setDisableEmailSent(false);
        setDisablingMethod(null);
        onStatus(result.message);
      }
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Could not disable MFA method. Please verify your code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePreferred(nextPref: MfaPreference) {
    if (!accessToken) return;
    onError(null);
    onStatus(null);
    setBusy(true);
    try {
      const res = await updateMfaPreference(accessToken, nextPref);
      setUserProfile(res.user);
      onStatus(res.message);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Could not update login MFA preference."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-1 flex-col gap-6">
      {/* Account Summary */}
      <div className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-ink sm:text-lg">
            Account &amp; Security
          </h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Sessions use HttpOnly cookies and in-memory access tokens only — zero
            credentials or sensitive data are stored in localStorage.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Email Address
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-ink">
              {user?.email}
            </p>
          </div>
          <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Enabled MFA Methods
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {enabledMethods.length > 0 ? (
                enabledMethods.map((m) => (
                  <span
                    key={m}
                    className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
                  >
                    {m === "passkey"
                      ? "Passkey"
                      : m === "totp"
                        ? "Authenticator"
                        : "Email OTP"}
                  </span>
                ))
              ) : (
                <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  MFA OFF
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Password Management */}
      <div className="space-y-4 border-t border-subtle pt-5">
        <div>
          <h3 className="text-sm font-bold text-ink">
            {hasPassword ? "Change Password" : "Set Account Password"}
          </h3>
          <p className="mt-0.5 text-xs text-ink-secondary">
            {hasPassword
              ? "Updating your password signs out all other active devices immediately."
              : "Your account uses Google Sign-In. Verify an email code to also enable password login."}
          </p>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-3">
          {hasPassword ? (
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-xs text-ink placeholder-ink-muted focus:border-brand focus:outline-none sm:max-w-sm"
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={pwBusy}
                onClick={() => void handleSendPasswordCode()}
                className="rounded-xl border border-subtle bg-surface-muted/50 px-3.5 py-2 text-xs font-semibold text-ink hover:border-brand/50 disabled:opacity-60"
              >
                {pwCodeSent ? "Resend Email Code" : "Send Verification Code"}
              </button>
              {pwCodeSent && (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pwEmailCode}
                  onChange={(e) =>
                    setPwEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="6-digit code"
                  className="w-36 rounded-xl border border-subtle bg-surface-muted/45 px-3 py-2 text-center font-mono text-xs tracking-widest text-ink focus:border-brand focus:outline-none"
                />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars, A-Z, a-z, 0-9)"
              className="w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-xs text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
            />
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="w-full rounded-xl border border-subtle bg-surface-muted/45 px-3.5 py-2.5 text-xs text-ink placeholder-ink-muted focus:border-brand focus:outline-none"
            />
          </div>

          {newPassword && (
            <div className="max-w-xs space-y-1">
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

          <button
            type="submit"
            disabled={pwBusy || (!hasPassword && pwEmailCode.length !== 6)}
            className="cm-gold-btn w-full rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
          >
            {pwBusy
              ? "Updating..."
              : hasPassword
                ? "Update Password"
                : "Set Password"}
          </button>
        </form>
      </div>

      {/* Multi-Factor Authentication Hub */}
      <div className="space-y-4 border-t border-subtle pt-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ink">
              Multi-Factor Authentication (MFA)
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Enable one or more methods. When multiple are enabled, the system
              automatically requests your strongest method (Passkey &rarr;
              Authenticator &rarr; Email OTP) or your selected default.
            </p>
          </div>
        </div>

        {/* Login Challenge Policy */}
        {enabledMethods.length > 0 && (
          <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Login MFA Method Selection
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {(["auto", ...enabledMethods] as MfaPreference[]).map((opt) => {
                const active = preferredMethod === opt;
                const label =
                  opt === "auto"
                    ? "Automatic (Recommended)"
                    : opt === "passkey"
                      ? "Passkey"
                      : opt === "totp"
                        ? "Google Authenticator"
                        : "Email OTP";
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleChangePreferred(opt)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text"
                        : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 1. Passkeys */}
        <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-bold text-ink">
                  Passkeys (Touch ID / Face ID / Security Key)
                </h4>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    hasPasskey
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "bg-surface-muted text-ink-muted"
                  }`}
                >
                  {hasPasskey ? `${passkeys.length} Active` : "Off"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Strongest phishing-resistant MFA using device biometrics or
                hardware keys.
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              value={passkeyLabel}
              onChange={(e) => setPasskeyLabel(e.target.value)}
              placeholder="Device name (e.g. Laptop Touch ID)"
              maxLength={60}
              className="w-full rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-ink placeholder-ink-muted focus:border-brand focus:outline-none sm:w-64"
            />
            <button
              type="button"
              disabled={passkeyBusy || !isPasskeySupported()}
              onClick={() => void handleAddPasskey()}
              className="cm-gold-btn rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:opacity-60"
            >
              {passkeyBusy ? "Registering..." : "+ Add Passkey"}
            </button>
          </div>
          {!isPasskeySupported() && (
            <p className="mt-2 text-[11px] text-amber-500">
              Passkeys require a modern HTTPS or localhost browser.
            </p>
          )}

          {passkeys.length > 0 && (
            <ul className="mt-3 divide-y divide-subtle/60 border-t border-subtle/60">
              {passkeys.map((pk) => (
                <li
                  key={pk.id}
                  className="flex items-center justify-between gap-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {pk.device_name}
                    </p>
                    <p className="text-[10px] text-ink-muted">
                      Added {new Date(pk.created_at).toLocaleDateString()}
                      {pk.last_used_at
                        ? ` · Last used ${new Date(pk.last_used_at).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={passkeyBusy}
                    onClick={() => void handleRemovePasskey(pk.id)}
                    className="rounded-lg border border-rose-500/35 px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 2. Google Authenticator (TOTP) */}
        <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-bold text-ink">
                  Google Authenticator / TOTP App
                </h4>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    hasTotp
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "bg-surface-muted text-ink-muted"
                  }`}
                >
                  {hasTotp ? "Enabled" : "Off"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Time-based 6-digit codes encrypted with AES-256-GCM at rest.
              </p>
            </div>
            {hasTotp ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSetupState(null);
                  setDisablingMethod("totp");
                  setDisableCode("");
                }}
                className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10"
              >
                Disable
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartSetup("totp")}
                className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand/50"
              >
                Setup Authenticator
              </button>
            )}
          </div>
        </div>

        {/* 3. Email OTP */}
        <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-bold text-ink">
                  Email One-Time Passcode (OTP)
                </h4>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    hasEmailOtp
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "bg-surface-muted text-ink-muted"
                  }`}
                >
                  {hasEmailOtp ? "Enabled" : "Off"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Receive a 6-digit sign-in code at {user?.email}.
              </p>
            </div>
            {hasEmailOtp ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSetupState(null);
                  setDisablingMethod("email_otp");
                  setDisableCode("");
                  setDisableEmailSent(false);
                }}
                className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10"
              >
                Disable
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartSetup("email_otp")}
                className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand/50"
              >
                Setup Email OTP
              </button>
            )}
          </div>
        </div>

        {/* Active TOTP / Email OTP Setup Drawer */}
        {setupState && (
          <form
            onSubmit={handleConfirmSetup}
            className="space-y-4 rounded-xl border border-brand/35 bg-brand/5 p-4"
          >
            {setupState.method === "totp" ? (
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="rounded-lg bg-white p-2.5 shadow-sm">
                  <QRCodeSVG value={setupState.otpauth_uri} size={132} />
                </div>
                <div className="text-center text-xs text-ink-secondary sm:text-left">
                  <p className="font-semibold text-ink">
                    1. Scan QR code with Google Authenticator or Authy
                  </p>
                  <p className="mt-1">
                    Or enter this key manually:{" "}
                    <code className="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-brand-text">
                      {setupState.manual_secret}
                    </code>
                  </p>
                  <p className="mt-2 font-semibold text-ink">
                    2. Enter the 6-digit code below
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-ink-secondary">
                Enter the 6-digit verification code sent to{" "}
                <span className="font-semibold text-ink">{user?.email}</span>.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={confirmCode}
                onChange={(e) =>
                  setConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="123456"
                className="w-36 rounded-lg border border-subtle bg-surface px-3 py-2 text-center font-mono text-sm tracking-widest text-ink focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || confirmCode.length !== 6}
                className="cm-gold-btn rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {busy ? "Verifying..." : "Verify & Enable"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupState(null);
                  setConfirmCode("");
                }}
                className="rounded-lg px-3 py-2 text-xs text-ink-secondary hover:text-ink"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Independent Disable Confirmation */}
        {disablingMethod && (
          <form
            onSubmit={handleDisableMethod}
            className="space-y-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4"
          >
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-200">
              Disable{" "}
              {disablingMethod === "totp"
                ? "Google Authenticator"
                : "Email OTP"}{" "}
              (other enabled MFA methods stay active)
            </p>
            <div className="flex flex-wrap gap-2">
              {(disablingMethod === "totp" || disableEmailSent) && (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={disableCode}
                  onChange={(e) =>
                    setDisableCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="6-digit code"
                  className="w-36 rounded-lg border border-rose-500/40 bg-surface px-3 py-2 text-center font-mono text-sm tracking-widest text-ink focus:border-rose-400 focus:outline-none"
                />
              )}
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg border border-rose-500/50 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/30 disabled:opacity-60 dark:text-rose-200"
              >
                {disablingMethod === "email_otp" && !disableEmailSent
                  ? "Send Email Code"
                  : "Confirm Disable"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDisablingMethod(null);
                  setDisableCode("");
                  setDisableEmailSent(false);
                }}
                className="rounded-lg px-3 py-2 text-xs text-ink-secondary hover:text-ink"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
