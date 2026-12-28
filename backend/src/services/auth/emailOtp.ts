import type { Env } from "../../types/env";
import {
  hasEmailProviderConfigured,
  sendTransactionalEmail,
} from "../notifications/emailProvider";

export const EMAIL_OTP_TTL_SECONDS = 10 * 60; // 10 minutes
export const PASSWORD_RESET_OTP_TTL_SECONDS = 15 * 60; // 15 minutes

export type EmailOtpPurpose =
  | "2fa_setup"
  | "2fa_login"
  | "2fa_disable"
  | "password_reset"
  | "password_set";

export class EmailDeliveryError extends Error {
  readonly code = "EMAIL_DELIVERY_FAILED";
  readonly statusCode = 502;

  constructor(message: string) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

export function generateEmailOtpCode(): string {
  const array = crypto.getRandomValues(new Uint32Array(1));
  const num = array[0] % 1_000_000;
  return num.toString().padStart(6, "0");
}

export async function sendEmailOtp(
  email: string,
  code: string,
  purpose: EmailOtpPurpose,
  env?: Env
): Promise<{ delivered: boolean }> {
  const providerMode = hasEmailProviderConfigured(env);

  const subjectMap: Record<EmailOtpPurpose, string> = {
    "2fa_setup": "Your CandleMind 2FA setup code",
    "2fa_login": "Your CandleMind sign-in verification code",
    "2fa_disable": "Confirm disabling CandleMind 2FA",
    password_reset: "Reset your CandleMind password",
    password_set: "Confirm setting your CandleMind password",
  };

  const ttlMinutes = purpose === "password_reset" ? 15 : 10;

  if (providerMode === "console") {
    console.info(
      `[CandleMind Email OTP] To: ${email} | Purpose: ${purpose} | Code: ${code} (valid ${ttlMinutes}m)`
    );
    return { delivered: false };
  }

  const res = await sendTransactionalEmail({
    to: email,
    subject: subjectMap[purpose],
    text: `Your CandleMind verification code is: ${code}\n\nThis code expires in ${ttlMinutes} minutes. If you did not request this code, you can safely ignore this email.`,
    env,
  });

  if (!res.delivered) {
    throw new EmailDeliveryError(
      res.error ??
        "Unable to send verification email right now. Please try again later."
    );
  }

  return { delivered: true };
}
