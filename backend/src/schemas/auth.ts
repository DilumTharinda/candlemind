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

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  auth_provider: z.string(),
  is_verified: z.boolean(),
  two_factor_enabled: z.boolean(),
  two_factor_method: z.string().nullable(),
  created_at: z.string(),
});

export const AuthTokenResponseSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  token_type: z.literal("bearer"),
  expires_in: z.number(),
  user: UserProfileSchema,
});

export type UserProfile = z.infer<typeof UserProfileSchema>;
export type AuthTokenResponse = z.infer<typeof AuthTokenResponseSchema>;
