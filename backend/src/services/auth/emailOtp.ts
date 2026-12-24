import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";

export const EMAIL_OTP_TTL_SECONDS = 10 * 60; // 10 minutes

export function generateEmailOtpCode(): string {
  const array = crypto.getRandomValues(new Uint32Array(1));
  const num = array[0] % 1_000_000;
  return num.toString().padStart(6, "0");
}

export async function sendEmailOtp(
  email: string,
  code: string,
  purpose: "2fa_setup" | "2fa_login" | "2fa_disable",
  env?: Env
): Promise<{ delivered: boolean }> {
  const apiKey = env?.RESEND_API_KEY;
  const from = env?.EMAIL_FROM ?? "CandleMind <onboarding@resend.dev>";

  const subjectMap: Record<typeof purpose, string> = {
    "2fa_setup": "Your CandleMind 2FA setup code",
    "2fa_login": "Your CandleMind sign-in verification code",
    "2fa_disable": "Confirm disabling CandleMind 2FA",
  };

  if (!apiKey) {
    // Local development fallback so email OTP can be tested without an email provider key
    console.info(
      `[CandleMind Email OTP] To: ${email} | Purpose: ${purpose} | Code: ${code} (valid 10m)`
    );
    return { delivered: false };
  }

  const res = await fetchWithTimeout(
    "https://api.resend.com/emails",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: subjectMap[purpose],
        text: `Your CandleMind verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this code, you can safely ignore this email.`,
      }),
    },
    10_000
  );

  if (!res.ok) {
    const details = await res.text().catch(() => "");
    throw new Error(`Failed to send verification email (${res.status}): ${details}`);
  }

  return { delivered: true };
}
