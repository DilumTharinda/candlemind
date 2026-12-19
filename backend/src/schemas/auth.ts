import { z } from "zod";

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
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code."),
});

export const Disable2FARequestSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter your 6-digit verification code.")
    .optional(),
  send_email_code: z.boolean().optional(),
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
    preferred_ai_model: z
      .enum([
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-2.0-flash",
      ])
      .optional(),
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
  two_factor_enabled: z.boolean(),
  two_factor_method: z.string().nullable(),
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
  two_factor_method: TwoFactorMethodSchema,
  two_factor_token: z.string(),
  message: z.string(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;
export type AuthTokenResponse = z.infer<typeof AuthTokenResponseSchema>;
export type TwoFactorChallengeResponse = z.infer<
  typeof TwoFactorChallengeResponseSchema
>;
