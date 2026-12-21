import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const progress = sqliteTable("progress", {
  id: integer("id").primaryKey(),
  unlocked: integer("unlocked").notNull().default(1),
  starsJson: text("stars_json").notNull().default("{}"),
  skippedJson: text("skipped_json").notNull().default("{}"),
  unlockAll: integer("unlock_all").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const chatMessages = sqliteTable("chat_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  role: text("role", { enum: ["user", "caine"] }).notNull(),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
