import { z } from "zod";

export const RootResponseSchema = z.object({
  message: z.string(),
  version: z.string(),
});

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
  environment: z.string(),
  database: z.enum(["connected", "disconnected"]),
  timescaledb_enabled: z.boolean(),
  timestamp: z.string(),
});

export type RootResponse = z.infer<typeof RootResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
