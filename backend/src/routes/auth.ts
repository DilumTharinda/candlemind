import { Hono } from "hono";
import type { AuthVariables } from "../middleware/auth";
import type { Env } from "../types/env";
import { credentialsRoutes } from "./auth/credentials";
import { oauthRoutes } from "./auth/oauth";
import { passkeyRoutes } from "./auth/passkeys";
import { twoFactorRoutes } from "./auth/twoFactor";

export const authRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

authRoute.route("/", credentialsRoutes);
authRoute.route("/", oauthRoutes);
authRoute.route("/", twoFactorRoutes);
authRoute.route("/", passkeyRoutes);
