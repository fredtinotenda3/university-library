import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/* -------------------------------------------------------------------------- */
/* Enums                                                                      */
/* -------------------------------------------------------------------------- */

export const STATUS_ENUM = pgEnum("status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

/** @deprecated Legacy global role. Authorization now lives on `memberships`. */
export const ROLE_ENUM = pgEnum("role", ["USER", "ADMIN"]);

export const MEMBERSHIP_ROLE_ENUM = pgEnum("membership_role", [
  "MEMBER",
  "LIBRARIAN",
  "ADMIN",
]);

export const BORROW_STATUS_ENUM = pgEnum("borrow_status", [
  "BORROWED",
  "RETURNED",
]);

export const INSTITUTION_TYPE_ENUM = pgEnum("institution_type", [
  "HIGH_SCHOOL",
  "COLLEGE",
  "UNIVERSITY",
]);

/* -------------------------------------------------------------------------- */
/* Identity (global, not tenant-scoped)                                       */
/* -------------------------------------------------------------------------- */

/**
 * A person. One identity can belong to several institutions through
 * `memberships` (e.g. a lecturer who also teaches at a college).
 *
 * `role`, `status`, `universityId` and `universityCard` are LEGACY columns kept
 * for the expand/contract migration. They are no longer read by the app and are
 * removed in a later migration once every environment has been backfilled.
 */
export const users = pgTable("users", {
  id: uuid("id").notNull().primaryKey().defaultRandom(),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  universityId: integer("university_id"),
  universityCard: text("university_card"),
  status: STATUS_ENUM("status").default("PENDING"),
  role: ROLE_ENUM("role").default("USER"),
  lastActivityDate: date("last_activity_date").defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

/* -------------------------------------------------------------------------- */
/* Tenancy                                                                    */
/* -------------------------------------------------------------------------- */

export const institutions = pgTable(
  "institutions",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    slug: varchar("slug", { length: 63 }).notNull().unique(),
    name: varchar("name", { length: 255 }).notNull(),
    type: INSTITUTION_TYPE_ENUM("type").notNull().default("UNIVERSITY"),
    timezone: varchar("timezone", { length: 64 })
      .notNull()
      .default("Africa/Harare"),
    loanDays: integer("loan_days").notNull().default(7),
    maxActiveLoans: integer("max_active_loans").notNull().default(5),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("institutions_loan_days_range", sql`${t.loanDays} BETWEEN 1 AND 120`),
    check(
      "institutions_max_loans_range",
      sql`${t.maxActiveLoans} BETWEEN 1 AND 50`,
    ),
    check(
      "institutions_slug_format",
      sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'`,
    ),
  ],
);

/**
 * Links a person to an institution and carries everything that is specific to
 * that relationship: role, approval status, the institution-issued number
 * (student / staff / registration number) and the verification document.
 */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    role: MEMBERSHIP_ROLE_ENUM("role").notNull().default("MEMBER"),
    status: STATUS_ENUM("status").notNull().default("PENDING"),
    memberNumber: varchar("member_number", { length: 64 }).notNull(),
    idDocumentPath: text("id_document_path"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("memberships_user_institution_key").on(t.userId, t.institutionId),
    unique("memberships_institution_number_key").on(
      t.institutionId,
      t.memberNumber,
    ),
    index("memberships_institution_status_idx").on(t.institutionId, t.status),
  ],
);

/* -------------------------------------------------------------------------- */
/* Library (tenant-scoped, protected by row level security)                   */
/* -------------------------------------------------------------------------- */

export const books = pgTable(
  "books",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    title: varchar("title", { length: 255 }).notNull(),
    author: varchar("author", { length: 255 }).notNull(),
    genre: text("genre").notNull(),
    rating: integer("rating").notNull(),
    coverUrl: text("cover_url").notNull(),
    coverColor: varchar("cover_color", { length: 7 }).notNull(),
    description: text("description").notNull(),
    totalCopies: integer("total_copies").notNull().default(1),
    availableCopies: integer("available_copies").notNull().default(0),
    videoUrl: text("video_url").notNull(),
    summary: varchar("summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    // Target of the composite foreign key from borrow_records, which makes it
    // impossible to borrow a book that belongs to another institution.
    unique("books_institution_id_key").on(t.institutionId, t.id),
    check(
      "books_copies_consistent",
      sql`${t.totalCopies} >= 0 AND ${t.availableCopies} >= 0 AND ${t.availableCopies} <= ${t.totalCopies}`,
    ),
    index("books_institution_created_idx").on(t.institutionId, t.createdAt),
    index("books_institution_genre_idx").on(t.institutionId, t.genre),
  ],
);

export const borrowRecords = pgTable(
  "borrow_records",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    bookId: uuid("book_id").notNull(),
    borrowDate: timestamp("borrow_date", { withTimezone: true })
      .defaultNow()
      .notNull(),
    dueDate: date("due_date").notNull(),
    returnDate: date("return_date"),
    status: BORROW_STATUS_ENUM("status").default("BORROWED").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "borrow_records_book_fk",
      columns: [t.institutionId, t.bookId],
      foreignColumns: [books.institutionId, books.id],
    }),
    // A member cannot hold two active loans of the same title.
    uniqueIndex("borrow_records_one_active_loan_idx")
      .on(t.institutionId, t.userId, t.bookId)
      .where(sql`${t.status} = 'BORROWED'`),
    index("borrow_records_user_idx").on(t.institutionId, t.userId, t.status),
    index("borrow_records_status_due_idx").on(
      t.institutionId,
      t.status,
      t.dueDate,
    ),
    check(
      "borrow_records_return_consistent",
      sql`(${t.status} = 'RETURNED') = (${t.returnDate} IS NOT NULL)`,
    ),
  ],
);

/** Append-only record of privileged actions. */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: uuid("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("audit_logs_institution_created_idx").on(
      t.institutionId,
      t.createdAt,
    ),
  ],
);

export type Institution = typeof institutions.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type BookRow = typeof books.$inferSelect;
export type BorrowRecordRow = typeof borrowRecords.$inferSelect;
