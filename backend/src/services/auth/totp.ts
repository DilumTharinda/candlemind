import * as OTPAuth from "otpauth";

const TOTP_ISSUER = "CandleMind";

export interface TotpSetupData {
  secretBase32: string;
  otpauthUri: string;
}

export function generateTotpSetup(email: string): TotpSetupData {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret,
  });

  return {
    secretBase32: secret.base32,
    otpauthUri: totp.toString(),
  };
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  email: string
): boolean {
  const cleaned = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;

  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: cleaned, window: 1 });
  return delta !== null;
}
