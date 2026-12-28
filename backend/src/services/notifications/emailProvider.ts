import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";

export type EmailProviderMode = "brevo" | "console";

export interface TransactionalEmailResult {
  delivered: boolean;
  mode: EmailProviderMode;
  status?: number;
  messageId?: string;
  /** Safe, sanitized user-facing error message (never includes raw provider text, emails, or config secrets). */
  error?: string;
}

const SAFE_CONFIG_ERROR =
  "Email service is not configured yet. Please try again later.";
const SAFE_DELIVERY_ERROR =
  "Unable to deliver email right now. Please try again later or contact support.";
const SAFE_NETWORK_ERROR =
  "Email delivery is temporarily unavailable. Please try again later.";

export function readEnvString(
  envVal?: string,
  fallbackProcessKey?: string
): string {
  let raw = envVal;
  if (
    (!raw || !raw.trim()) &&
    fallbackProcessKey &&
    typeof process !== "undefined"
  ) {
    raw = process.env?.[fallbackProcessKey];
  }
  const trimmed = (raw ?? "").trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseSenderAddress(fromRaw: string): {
  name: string;
  email: string;
} {
  const cleaned = fromRaw.trim();
  const match = cleaned.match(/^(.*?)<([^>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, "") || "CandleMind";
    const email = match[2].trim();
    return { name, email };
  }
  return { name: "CandleMind", email: cleaned };
}

export function hasEmailProviderConfigured(env?: Env): EmailProviderMode {
  if (readEnvString(env?.BREVO_API_KEY, "BREVO_API_KEY")) return "brevo";
  return "console";
}

function buildBrevoDevHint(status: number, message: string): string | undefined {
  const lower = message.toLowerCase();
  if (status === 401 || lower.includes("unauthorized") || lower.includes("key")) {
    return "Your BREVO_API_KEY appears invalid or revoked. Generate a new v3 API key in Brevo (SMTP & API -> API Keys) and restart the backend.";
  }
  if (
    status === 400 ||
    lower.includes("sender") ||
    lower.includes("not valid") ||
    lower.includes("verify")
  ) {
    return "Verify your sender email in Brevo (Senders, Domains & Dedicated IPs -> Senders) and set EMAIL_FROM=CandleMind <your-email@gmail.com> in .env.";
  }
  return undefined;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  env?: Env;
}): Promise<TransactionalEmailResult> {
  const mode = hasEmailProviderConfigured(params.env);

  if (mode === "brevo") {
    const apiKey = readEnvString(params.env?.BREVO_API_KEY, "BREVO_API_KEY");
    const rawFrom = readEnvString(params.env?.EMAIL_FROM, "EMAIL_FROM");
    const sender = parseSenderAddress(rawFrom);

    if (!sender.email || !sender.email.includes("@")) {
      console.warn(
        "Brevo configuration error: EMAIL_FROM must be set to your verified Brevo sender email (e.g. EMAIL_FROM=CandleMind <your-email@gmail.com> in .env)."
      );
      return {
        delivered: false,
        mode: "brevo",
        error: SAFE_CONFIG_ERROR,
      };
    }

    try {
      const res = await fetchWithTimeout(
        "https://api.brevo.com/v3/smtp/email",
        {
          method: "POST",
          headers: {
            "api-key": apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender,
            to: [{ email: params.to }],
            subject: params.subject,
            textContent: params.text,
            ...(params.html ? { htmlContent: params.html } : {}),
          }),
        },
        10_000
      );

      if (!res.ok) {
        const rawText = await res.text().catch(() => "");
        let errorMsg = rawText.trim() || `Brevo returned HTTP ${res.status}.`;
        try {
          const parsed = JSON.parse(rawText) as { message?: string };
          if (typeof parsed?.message === "string" && parsed.message.trim()) {
            errorMsg = parsed.message.trim();
          }
        } catch {
          // Keep raw text fallback for server logs only
        }
        const devHint = buildBrevoDevHint(res.status, errorMsg);
        console.warn(
          `Brevo email failed (${res.status}): ${errorMsg}${devHint ? ` — ${devHint}` : ""}`
        );
        return {
          delivered: false,
          mode: "brevo",
          status: res.status,
          error: SAFE_DELIVERY_ERROR,
        };
      }

      let messageId: string | undefined;
      try {
        const data = (await res.json()) as { messageId?: string };
        if (typeof data?.messageId === "string" && data.messageId.trim()) {
          messageId = data.messageId.trim();
        }
      } catch {
        // Response may not include JSON messageId
      }
      return { delivered: true, mode: "brevo", status: res.status, messageId };
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : "Network error contacting Brevo.";
      console.warn("Brevo email error:", errorMsg);
      return { delivered: false, mode: "brevo", error: SAFE_NETWORK_ERROR };
    }
  }

  console.info(
    `[CandleMind Notification Email] To: ${params.to} | Subject: ${params.subject} | ${params.text}`
  );
  return {
    delivered: false,
    mode: "console",
    error: SAFE_CONFIG_ERROR,
  };
}
