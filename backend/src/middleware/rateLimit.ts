import type { MiddlewareHandler } from "hono";

import { TtlCache } from "../lib/ttlCache";
import type { Env } from "../types/env";

export interface RateLimitOptions {
  /** Logical bucket namespace (e.g. "auth-login", "ai-analyze") */
  keyPrefix: string;
  /** Maximum allowed requests within `windowMs` */
  maxRequests: number;
  /** Sliding window duration in milliseconds */
  windowMs: number;
  /** Key by authenticated user ID when available, falling back to client IP */
  byUser?: boolean;
  /** Allow exercising the limiter inside Vitest unit tests */
  forceInTest?: boolean;
}

const buckets = new TtlCache<string, number[]>(2000);

function isVitestRuntime(): boolean {
  return (
    typeof process !== "undefined" &&
    typeof process.env === "object" &&
    process.env !== null &&
    process.env.VITEST === "true"
  );
}

function resolveClientIp(req: { header: (name: string) => string | undefined }): string {
  const cfIp = req.header("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  const forwarded = req.header("X-Forwarded-For")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const realIp = req.header("X-Real-IP")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function createRateLimiter(
  options: RateLimitOptions
): MiddlewareHandler<{ Bindings: Env }> {
  const {
    keyPrefix,
    maxRequests,
    windowMs,
    byUser = false,
    forceInTest = false,
  } = options;

  return async (c, next) => {
    if (!forceInTest && isVitestRuntime()) {
      await next();
      return;
    }

    const now = Date.now();
    const authUser = byUser
      ? (c.get("authUser" as never) as { id?: string } | undefined)
      : undefined;
    const identity =
      byUser && authUser?.id ? `u:${authUser.id}` : `ip:${resolveClientIp(c.req)}`;
    const bucketKey = `${keyPrefix}:${identity}`;

    const existing = buckets.get(bucketKey, now) ?? [];
    const cutoff = now - windowMs;
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0] ?? now;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestInWindow + windowMs - now) / 1000)
      );
      c.header("Retry-After", String(retryAfterSec));
      c.header("X-RateLimit-Limit", String(maxRequests));
      c.header("X-RateLimit-Remaining", "0");
      return c.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
          },
        },
        429
      );
    }

    recent.push(now);
    buckets.set(bucketKey, recent, windowMs, now);
    c.header("X-RateLimit-Limit", String(maxRequests));
    c.header("X-RateLimit-Remaining", String(Math.max(0, maxRequests - recent.length)));
    await next();
  };
}

export function resetRateLimiterForTests(): void {
  buckets.clear();
}
