import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./columns";
import { post } from "./post";

export type NewsletterSubscriberStatus =
  | "pending"
  | "active"
  | "unsubscribed";

export const newsletterSubscriber = sqliteTable(
  "newsletter_subscriber",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull().unique(),
    status: text("status")
      .$type<NewsletterSubscriberStatus>()
      .notNull()
      .default("pending"),
    confirmTokenHash: text("confirm_token_hash").notNull().default(""),
    unsubscribeToken: text("unsubscribe_token").notNull().unique(),
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
    unsubscribedAt: integer("unsubscribed_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_newsletter_subscriber_status").on(t.status, t.createdAt),
  ],
);

export const newsletterBroadcast = sqliteTable(
  "newsletter_broadcast",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id").references(() => post.id, {
      onDelete: "set null",
    }),
    subject: text("subject").notNull(),
    recipientCount: integer("recipient_count").notNull().default(0),
    sentCount: integer("sent_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("idx_newsletter_broadcast_created").on(t.createdAt)],
);
