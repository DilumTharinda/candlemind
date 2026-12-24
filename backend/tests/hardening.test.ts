import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import app from "../src/index";
import { TtlCache } from "../src/lib/ttlCache";
import {
  createRateLimiter,
  resetRateLimiterForTests,
} from "../src/middleware/rateLimit";

describe("Hardening: TtlCache, Rate Limiter & HTTP Security Headers", () => {
  it("enforces TTL expiration and LRU maxEntries cap in TtlCache", () => {
    const cache = new TtlCache<string, number>(10);
    const t0 = 1_000_000;

    for (let i = 0; i < 12; i++) {
      cache.set(`k${i}`, i, 5_000, t0);
    }

    // Bounded to maxEntries (10); oldest k0 and k1 evicted
    expect(cache.size).toBe(10);
    expect(cache.get("k0", t0)).toBeUndefined();
    expect(cache.get("k1", t0)).toBeUndefined();
    expect(cache.get("k11", t0)).toBe(11);

    // Expires cleanly after TTL
    expect(cache.get("k11", t0 + 5_001)).toBeUndefined();
  });

  it("enforces sliding-window rate limits and returns 429 with Retry-After", async () => {
    resetRateLimiterForTests();
    const testApp = new Hono();
    testApp.use(
      "/limited",
      createRateLimiter({
        keyPrefix: "unit-test-bucket",
        maxRequests: 2,
        windowMs: 60_000,
        forceInTest: true,
      })
    );
    testApp.get("/limited", (c) => c.json({ ok: true }, 200));

    const headers = { "CF-Connecting-IP": "203.0.113.10" };
    const r1 = await testApp.request("/limited", { headers });
    const r2 = await testApp.request("/limited", { headers });
    const r3 = await testApp.request("/limited", { headers });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(Number(r3.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    // Separate IP is isolated and unaffected
    const rOther = await testApp.request("/limited", {
      headers: { "CF-Connecting-IP": "203.0.113.99" },
    });
    expect(rOther.status).toBe(200);
  });

  it("attaches defense-in-depth HTTP security headers to API responses", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(res.headers.get("Permissions-Policy")).toContain("camera=()");
  });
});
