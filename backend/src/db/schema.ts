import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  password_hash: text("password_hash"),
  auth_provider: text("auth_provider").notNull().default("email"),
  google_id: text("google_id"),
  is_verified: boolean("is_verified").notNull().default(false),
  two_factor_enabled: boolean("two_factor_enabled").notNull().default(false),
  two_factor_method: text("two_factor_method"),
  two_factor_secret: text("two_factor_secret"),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const refresh_tokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token_hash: text("token_hash").notNull().unique(),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("refresh_tokens_user_id_idx").on(table.user_id)]
);

export type UserRow = typeof users.$inferSelect;
export type RefreshTokenRow = typeof refresh_tokens.$inferSelect;
