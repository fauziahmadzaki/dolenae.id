import { index, integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { testimonialSourceEnum, testimonialStatusEnum } from "./enums";

/**
 * Testimonials / feedback submitted from the public "Kirim Masukan" form.
 * Entries only show on the landing page after an admin approves them.
 */
export const testimonials = pgTable(
  "testimonials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 120 }).notNull(),
    email: varchar("email", { length: 160 }),
    /** Free-form context shown under the name, e.g. "Pendaki, Yogyakarta". */
    role: varchar("role", { length: 120 }),
    category: varchar("category", { length: 40 }),
    message: text("message").notNull(),
    rating: integer("rating"),
    status: testimonialStatusEnum("status").notNull().default("pending"),
    source: testimonialSourceEnum("source").notNull().default("public"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    statusIdx: index("testimonials_status_idx").on(table.status),
    createdAtIdx: index("testimonials_created_at_idx").on(table.createdAt),
  }),
);

export type TestimonialRow = typeof testimonials.$inferSelect;
export type NewTestimonialRow = typeof testimonials.$inferInsert;
export type TestimonialStatus = typeof testimonials.$inferSelect.status;
export type TestimonialSource = typeof testimonials.$inferSelect.source;
