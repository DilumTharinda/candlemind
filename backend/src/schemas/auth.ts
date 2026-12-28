import { z } from "zod";
import { SUPPORTED_AI_MODEL_IDS } from "../services/vector-engine/gemini";

export const MfaMethodSchema = z.enum(["passkey", "totp", "email_otp"]);
export type MfaMethod = z.infer<typeof MfaMethodSchema>;

export const MfaPreferenceSchema = z.enum([
  "auto",
  "passkey",
  "totp",
  "email_otp",
]);
export type MfaPreference = z.infer<typeof MfaPreferenceSchema>;

export const StrongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long.")
  .max(128, "Password must be 128 characters or fewer.")
  .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
  .regex(/[a-z]/, "Password must include at least one lowercase letter.")
  .regex(/\d/, "Password must include at least one number.");

export const SignupRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters long.")
    .max(128, "Password must be 128 characters or fewer."),
});

export const LoginRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
  password: z.string().min(1, "Please enter your password."),
});

export const ForgotPasswordRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
});

export const ResetPasswordRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit reset code."),
  new_password: StrongPasswordSchema,
});

export const ChangePasswordRequestSchema = z.object({
  current_password: z.string().optional(),
  email_code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code.")
    .optional(),
  new_password: StrongPasswordSchema,
});

export const RefreshRequestSchema = z.object({
  refresh_token: z.string().min(1, "Refresh token is required."),
});

export const LogoutRequestSchema = z.object({
  refresh_token: z.string().min(1, "Refresh token is required."),
});

export const TwoFactorMethodSchema = z.enum(["totp", "email_otp"]);

export const Enable2FARequestSchema = z.object({
  method: TwoFactorMethodSchema,
});

export const Confirm2FARequestSchema = z.object({
  method: TwoFactorMethodSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code."),
});

export const Verify2FARequestSchema = z.object({
  two_factor_token: z.string().min(1, "Two-factor session token is required."),
  method: TwoFactorMethodSchema.optional(),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code."),
});

export const Disable2FARequestSchema = z.object({
  method: TwoFactorMethodSchema.optional(),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter your 6-digit verification code.")
    .optional(),
  send_email_code: z.boolean().optional(),
});

export const MfaPreferenceUpdateSchema = z.object({
  preferred_method: MfaPreferenceSchema,
});

export const MfaSendEmailOtpSchema = z.object({
  two_factor_token: z.string().min(1, "Two-factor session token is required."),
});

export const PasskeyRegisterVerifySchema = z.object({
  challenge: z.string().min(1),
  credential_id: z.string().min(1),
  client_data_json: z.string().min(1),
  authenticator_data: z.string().min(1),
  public_key: z.string().min(1),
  algorithm: z.number().int(),
  transports: z.array(z.string()).optional().default([]),
  device_name: z.string().trim().min(1).max(60).optional(),
});

export const PasskeyMfaOptionsSchema = z.object({
  two_factor_token: z.string().min(1),
});

export const PasskeyMfaVerifySchema = z.object({
  two_factor_token: z.string().min(1),
  challenge: z.string().min(1),
  credential_id: z.string().min(1),
  client_data_json: z.string().min(1),
  authenticator_data: z.string().min(1),
  signature: z.string().min(1),
});

export const AiModelOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.string(),
  tier: z.string(),
  speed: z.string(),
  description: z.string(),
});

export const UpdateUserSettingsSchema = z
  .object({
    preferred_ai_model: z.enum(SUPPORTED_AI_MODEL_IDS).optional(),
    default_min_rr: z.coerce
      .number()
      .min(1, "Minimum Risk/Reward must be at least 1:1.")
      .max(5, "Minimum Risk/Reward must be 5:1 or lower.")
      .optional(),
  })
  .refine(
    (data) =>
      data.preferred_ai_model !== undefined ||
      data.default_min_rr !== undefined,
    { message: "Provide at least one preference to update." }
  );

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  auth_provider: z.string(),
  is_verified: z.boolean(),
  has_password: z.boolean().optional(),
  two_factor_enabled: z.boolean(),
  two_factor_method: z.string().nullable(),
  mfa_methods: z.array(MfaMethodSchema).optional(),
  mfa_preferred_method: MfaPreferenceSchema.optional(),
  preferred_ai_model: z.string().optional(),
  default_min_rr: z.number().optional(),
  available_models: z.array(AiModelOptionSchema).optional(),
  created_at: z.string(),
});

export const AuthTokenResponseSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  token_type: z.literal("bearer"),
  expires_in: z.number(),
  user: UserProfileSchema,
});

export const TwoFactorChallengeResponseSchema = z.object({
  requires_2fa: z.literal(true),
  two_factor_method: MfaMethodSchema,
  selected_method: MfaMethodSchema.optional(),
  available_methods: z.array(MfaMethodSchema).optional(),
  two_factor_token: z.string(),
  message: z.string(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;
export type AuthTokenResponse = z.infer<typeof AuthTokenResponseSchema>;
export type TwoFactorChallengeResponse = z.infer<
  typeof TwoFactorChallengeResponseSchema
>;
