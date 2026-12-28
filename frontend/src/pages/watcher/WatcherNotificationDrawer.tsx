import { useEffect, useState } from "react";

import {
  ApiError,
  DEFAULT_NOTIFICATION_MATRIX,
  fetchUserPreferences,
  NOTIFICATION_EVENT_KEYS,
  saveUserPreferences,
  sendTestNotificationEmail,
  type NotificationEventKey,
  type NotificationMatrixDto,
} from "../../lib/api";

const EVENT_LABELS: Record<
  NotificationEventKey,
  { title: string; desc: string }
> = {
  entry_confirmed: {
    title: "Entry Confirmed",
    desc: "When a pending setup triggers its live entry confirmation.",
  },
  tp1_hit: {
    title: "TP1 Target Hit",
    desc: "First take-profit reached (scale out / move SL to BE).",
  },
  tp2_hit: {
    title: "TP2 Target Hit",
    desc: "Final target achieved and trade completed.",
  },
  sl_hit: {
    title: "Stop-Loss Hit",
    desc: "Stop-loss triggered with post-outcome AI review.",
  },
  invalidated: {
    title: "Setup Invalidated",
    desc: "Invalidation breached or missed move before entry.",
  },
  expired: {
    title: "Setup Expired",
    desc: "Timeframe horizon elapsed without hitting TP or SL.",
  },
  stagnation_warning: {
    title: "Stagnation Warning",
    desc: "Active trade stalls sideways after 10+ candles.",
  },
};

interface NotificationPrefsDrawerProps {
  open: boolean;
  accessToken: string | null;
  onClose: () => void;
}

export function NotificationPrefsDrawer({
  open,
  accessToken,
  onClose,
}: NotificationPrefsDrawerProps) {
  const [emailMasterEnabled, setEmailMasterEnabled] = useState(true);
  const [matrix, setMatrix] = useState<NotificationMatrixDto>({
    ...DEFAULT_NOTIFICATION_MATRIX,
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open || !accessToken) return;
    let cancelled = false;
    setLoading(true);
    setFeedback(null);
    fetchUserPreferences(accessToken)
      .then(({ preferences }) => {
        if (cancelled) return;
        setEmailMasterEnabled(preferences.email_alerts_enabled !== false);
        const saved = preferences.dashboard_config?.notification_matrix;
        setMatrix({
          ...DEFAULT_NOTIFICATION_MATRIX,
          ...(saved ?? {}),
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, accessToken]);

  if (!open) return null;

  function toggleChannel(key: NotificationEventKey, channel: "in_app" | "email") {
    setMatrix((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [channel]: !prev[key][channel],
      },
    }));
  }

  async function handleSave() {
    if (!accessToken) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveUserPreferences(accessToken, {
        email_alerts_enabled: emailMasterEnabled,
        dashboard_config: { notification_matrix: matrix },
      });
      setFeedback({ type: "ok", text: "Notification preferences saved." });
    } catch (err) {
      setFeedback({
        type: "err",
        text:
          err instanceof ApiError
            ? err.message
            : "Failed to save notification preferences.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTest() {
    if (!accessToken) return;
    setSendingTest(true);
    setFeedback(null);
    try {
      const res = await sendTestNotificationEmail(accessToken);
      if (!res.delivered) {
        setFeedback({
          type: "err",
          text: res.error || "Unable to deliver test email right now.",
        });
      } else {
        setFeedback({
          type: "ok",
          text:
            res.mode === "brevo"
              ? `Test email sent to ${res.email}.`
              : `Local mode: test alert logged to server console for ${res.email}.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: "err",
        text:
          err instanceof ApiError
            ? err.message
            : "Unable to send test email.",
      });
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-subtle bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-ink">
              Alert &amp; Email Preferences
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              Choose In-App and Email delivery separately for each event.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="rounded-lg border border-subtle px-2 py-1 text-xs text-ink-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading ? (
            <p className="text-xs text-ink-muted">Loading preferences...</p>
          ) : (
            <>
              {/* Master Controls */}
              <div className="space-y-2.5 rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-ink">
                  <span>Enable Email Notifications</span>
                  <input
                    type="checkbox"
                    checked={emailMasterEnabled}
                    onChange={(e) => setEmailMasterEnabled(e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-ink-secondary">
                  <span>Email only for Real-Money trades</span>
                  <input
                    type="checkbox"
                    checked={matrix.real_money_email_only}
                    disabled={!emailMasterEnabled}
                    onChange={(e) =>
                      setMatrix((prev) => ({
                        ...prev,
                        real_money_email_only: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-amber-500 disabled:opacity-40"
                  />
                </label>
              </div>

              {/* Matrix Header */}
              <div className="grid grid-cols-[1fr_64px_64px] items-center px-2 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                <span>Event</span>
                <span className="text-center">In-App</span>
                <span className="text-center">Email</span>
              </div>

              <div className="space-y-1.5">
                {NOTIFICATION_EVENT_KEYS.map((key) => {
                  const meta = EVENT_LABELS[key];
                  const pref = matrix[key];
                  return (
                    <div
                      key={key}
                      className="grid grid-cols-[1fr_64px_64px] items-center rounded-xl border border-subtle bg-canvas/40 px-3 py-2.5"
                    >
                      <div className="pr-2">
                        <p className="text-xs font-semibold text-ink">
                          {meta.title}
                        </p>
                        <p className="text-[10px] text-ink-muted">{meta.desc}</p>
                      </div>
                      <div className="flex justify-center">
                        <input
                          type="checkbox"
                          checked={pref.in_app}
                          onChange={() => toggleChannel(key, "in_app")}
                          aria-label={`${meta.title} in-app`}
                          className="h-4 w-4 cursor-pointer accent-emerald-500"
                        />
                      </div>
                      <div className="flex justify-center">
                        <input
                          type="checkbox"
                          checked={pref.email}
                          disabled={!emailMasterEnabled}
                          onChange={() => toggleChannel(key, "email")}
                          aria-label={`${meta.title} email`}
                          className="h-4 w-4 cursor-pointer accent-amber-500 disabled:opacity-35"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {feedback && (
                <p
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    feedback.type === "ok"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-500"
                  }`}
                >
                  {feedback.text}
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-5 py-3.5">
          <button
            type="button"
            disabled={sendingTest || loading}
            onClick={() => void handleSendTest()}
            className="rounded-lg border border-subtle px-3 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-50"
          >
            {sendingTest ? "Sending..." : "Send Test Email"}
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSave()}
            className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Preferences"}
          </button>
        </div>
      </aside>
    </div>
  );
}
