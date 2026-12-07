import {
  boolean,
  check,
  date,
  time,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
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
  "TEACHER",
  "BURSAR",
]);

export const ASSESSMENT_KIND_ENUM = pgEnum("assessment_kind", [
  "TEST",
  "EXAM",
  "ASSIGNMENT",
]);

export const ATTENDANCE_STATUS_ENUM = pgEnum("attendance_status", [
  "PRESENT",
  "ABSENT",
  "LATE",
  "EXCUSED",
]);

export const BORROW_STATUS_ENUM = pgEnum("borrow_status", [
  "BORROWED",
  "RETURNED",
]);

export const ENROLMENT_STATUS_ENUM = pgEnum("enrolment_status", [
  "ACTIVE",
  "WITHDRAWN",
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
    /** Grade bands [{ min, grade }]; NULL means the built-in default scale. */
    gradeScale: jsonb("grade_scale").$type<{ min: number; grade: string }[]>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "institutions_grade_scale_shape",
      sql`${t.gradeScale} IS NULL OR (jsonb_typeof(${t.gradeScale}) = 'array' AND jsonb_array_length(${t.gradeScale}) BETWEEN 2 AND 15)`,
    ),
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
    // Target of composite foreign keys from the academic tables.
    unique("memberships_institution_id_key").on(t.institutionId, t.id),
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

/* -------------------------------------------------------------------------- */
/* Academics (tenant-scoped, protected by row level security)                 */
/* -------------------------------------------------------------------------- */

/** A school year / academic year. At most one per institution is "current". */
export const academicYears = pgTable(
  "academic_years",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 100 }).notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("academic_years_institution_id_key").on(t.institutionId, t.id),
    unique("academic_years_institution_name_key").on(t.institutionId, t.name),
    uniqueIndex("academic_years_one_current_idx")
      .on(t.institutionId)
      .where(sql`${t.isCurrent}`),
    check("academic_years_dates_ordered", sql`${t.endDate} > ${t.startDate}`),
  ],
);

/** A subject or course (e.g. MATH101). Reused by classes across years. */
export const subjects = pgTable(
  "subjects",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("subjects_institution_id_key").on(t.institutionId, t.id),
    unique("subjects_institution_code_key").on(t.institutionId, t.code),
  ],
);

/**
 * A teaching group in one academic year: a form class ("Form 1A"), a course
 * section ("MATH101 - Group B") or a cohort. Subject and teacher are optional.
 * Composite foreign keys keep every reference inside the same institution.
 */
export const classes = pgTable(
  "classes",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    academicYearId: uuid("academic_year_id").notNull(),
    subjectId: uuid("subject_id"),
    teacherMembershipId: uuid("teacher_membership_id"),
    name: varchar("name", { length: 255 }).notNull(),
    capacity: integer("capacity"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("classes_institution_id_key").on(t.institutionId, t.id),
    unique("classes_year_name_key").on(t.institutionId, t.academicYearId, t.name),
    foreignKey({
      name: "classes_year_fk",
      columns: [t.institutionId, t.academicYearId],
      foreignColumns: [academicYears.institutionId, academicYears.id],
    }),
    foreignKey({
      name: "classes_subject_fk",
      columns: [t.institutionId, t.subjectId],
      foreignColumns: [subjects.institutionId, subjects.id],
    }),
    foreignKey({
      name: "classes_teacher_fk",
      columns: [t.institutionId, t.teacherMembershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("classes_capacity_range", sql`${t.capacity} IS NULL OR ${t.capacity} BETWEEN 1 AND 2000`),
    index("classes_year_idx").on(t.institutionId, t.academicYearId),
    index("classes_teacher_idx").on(t.institutionId, t.teacherMembershipId),
  ],
);

/** A person's place in a class. Withdrawing keeps the row (history); re-enrolling reactivates it. */
export const enrolments = pgTable(
  "enrolments",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    status: ENROLMENT_STATUS_ENUM("status").notNull().default("ACTIVE"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    unique("enrolments_class_member_key").on(t.classId, t.membershipId),
    foreignKey({
      name: "enrolments_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    foreignKey({
      name: "enrolments_membership_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check(
      "enrolments_withdrawn_consistent",
      sql`(${t.status} = 'WITHDRAWN') = (${t.withdrawnAt} IS NOT NULL)`,
    ),
    index("enrolments_member_idx").on(t.institutionId, t.membershipId, t.status),
    index("enrolments_class_idx").on(t.institutionId, t.classId, t.status),
  ],
);

/** One person's attendance in one class on one calendar day (the institution's local date). */
export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    date: date("date").notNull(),
    status: ATTENDANCE_STATUS_ENUM("status").notNull(),
    note: varchar("note", { length: 255 }),
    recordedBy: uuid("recorded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("attendance_class_member_date_key").on(t.classId, t.membershipId, t.date),
    foreignKey({
      name: "attendance_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    foreignKey({
      name: "attendance_membership_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    index("attendance_class_date_idx").on(t.institutionId, t.classId, t.date),
    index("attendance_member_idx").on(t.institutionId, t.membershipId, t.date),
  ],
);

/** One weekly session of a class (weekday 1 = Monday .. 7 = Sunday). Clashes are checked by the service under a lock. */
export const timetableSlots = pgTable(
  "timetable_slots",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").notNull(),
    weekday: integer("weekday").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    room: varchar("room", { length: 60 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("timetable_class_start_key").on(t.classId, t.weekday, t.startTime),
    foreignKey({
      name: "timetable_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    check("timetable_weekday_range", sql`${t.weekday} BETWEEN 1 AND 7`),
    check("timetable_time_order", sql`${t.endTime} > ${t.startTime}`),
    index("timetable_class_idx").on(t.institutionId, t.classId),
    index("timetable_day_idx").on(t.institutionId, t.weekday, t.startTime),
  ],
);

/** A test, exam or assignment for one class. Marks are hidden from students until published. */
export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    kind: ASSESSMENT_KIND_ENUM("kind").notNull().default("TEST"),
    maxScore: numeric("max_score", { precision: 6, scale: 2 }).notNull(),
    /** Share of the class result, in percent points relative to the other assessments. */
    weight: integer("weight").notNull().default(100),
    heldOn: date("held_on"),
    isPublished: boolean("is_published").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("assessments_institution_id_key").on(t.institutionId, t.id),
    unique("assessments_class_title_key").on(t.classId, t.title),
    foreignKey({
      name: "assessments_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    check("assessments_max_score_range", sql`${t.maxScore} > 0 AND ${t.maxScore} <= 1000`),
    check("assessments_weight_range", sql`${t.weight} BETWEEN 1 AND 100`),
    index("assessments_class_idx").on(t.institutionId, t.classId),
  ],
);

/** A person's score in one assessment. `score` NULL means "no mark" (cleared or absent). */
export const marks = pgTable(
  "marks",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    assessmentId: uuid("assessment_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    score: numeric("score", { precision: 6, scale: 2 }),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("marks_assessment_member_key").on(t.assessmentId, t.membershipId),
    foreignKey({
      name: "marks_assessment_fk",
      columns: [t.institutionId, t.assessmentId],
      foreignColumns: [assessments.institutionId, assessments.id],
    }),
    foreignKey({
      name: "marks_membership_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("marks_score_non_negative", sql`${t.score} IS NULL OR ${t.score} >= 0`),
    index("marks_member_idx").on(t.institutionId, t.membershipId),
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
export type AcademicYearRow = typeof academicYears.$inferSelect;
export type SubjectRow = typeof subjects.$inferSelect;
export type ClassRow = typeof classes.$inferSelect;
export type EnrolmentRow = typeof enrolments.$inferSelect;
export type AttendanceRecordRow = typeof attendanceRecords.$inferSelect;
export type AssessmentRow = typeof assessments.$inferSelect;
export type MarkRow = typeof marks.$inferSelect;

/** Currencies an institution may bill in. */
export const FEE_CURRENCIES = ["USD", "ZWG"] as const;
export const PAYMENT_METHODS = ["CASH", "ECOCASH", "BANK", "CARD", "OTHER"] as const;

/**
 * Something a student owes. Amounts are integer minor units (cents). Rows are never edited or
 * deleted: a mistake is voided (with a reason) and, if needed, re-issued. A trigger enforces this.
 */
export const feeCharges = pgTable(
  "fee_charges",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    membershipId: uuid("membership_id").notNull(),
    classId: uuid("class_id"),
    title: varchar("title", { length: 120 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    dueDate: date("due_date"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "set null" }),
    voidReason: varchar("void_reason", { length: 255 }),
  },
  (t) => [
    foreignKey({
      name: "fee_charges_membership_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    foreignKey({
      name: "fee_charges_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    check("fee_charges_currency", sql`${t.currency} IN ('USD', 'ZWG')`),
    check("fee_charges_amount_range", sql`${t.amountCents} BETWEEN 1 AND 1000000000`),
    check("fee_charges_void_pair", sql`(${t.voidedAt} IS NULL) = (${t.voidReason} IS NULL)`),
    // A class cannot be billed twice for the same item (until the first charge is voided).
    uniqueIndex("fee_charges_class_item_key")
      .on(t.institutionId, t.classId, t.membershipId, t.title)
      .where(sql`${t.classId} IS NOT NULL AND ${t.voidedAt} IS NULL`),
    index("fee_charges_member_idx").on(t.institutionId, t.membershipId),
  ],
);

/** Money received. Receipt numbers run 1, 2, 3 ... per institution. Immutable like charges. */
export const feePayments = pgTable(
  "fee_payments",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    membershipId: uuid("membership_id").notNull(),
    receiptNumber: integer("receipt_number").notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    method: varchar("method", { length: 10 }).notNull(),
    reference: varchar("reference", { length: 80 }),
    receivedOn: date("received_on").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "set null" }),
    voidReason: varchar("void_reason", { length: 255 }),
  },
  (t) => [
    unique("fee_payments_receipt_key").on(t.institutionId, t.receiptNumber),
    foreignKey({
      name: "fee_payments_membership_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("fee_payments_currency", sql`${t.currency} IN ('USD', 'ZWG')`),
    check("fee_payments_method", sql`${t.method} IN ('CASH', 'ECOCASH', 'BANK', 'CARD', 'OTHER')`),
    check("fee_payments_amount_range", sql`${t.amountCents} BETWEEN 1 AND 1000000000`),
    check("fee_payments_void_pair", sql`(${t.voidedAt} IS NULL) = (${t.voidReason} IS NULL)`),
    index("fee_payments_member_idx").on(t.institutionId, t.membershipId),
  ],
);

/**
 * A notice to everyone in the institution (class_id NULL) or to one class.
 * Never deleted: it is archived. Only archived_at / archived_by may change (column-level grant).
 */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    classId: uuid("class_id"),
    title: varchar("title", { length: 150 }).notNull(),
    body: text("body").notNull(),
    authorMembershipId: uuid("author_membership_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    unique("announcements_institution_id_key").on(t.institutionId, t.id),
    foreignKey({
      name: "announcements_class_fk",
      columns: [t.institutionId, t.classId],
      foreignColumns: [classes.institutionId, classes.id],
    }),
    foreignKey({
      name: "announcements_author_fk",
      columns: [t.institutionId, t.authorMembershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("announcements_title_len", sql`char_length(btrim(${t.title})) >= 2`),
    check("announcements_body_len", sql`char_length(btrim(${t.body})) BETWEEN 1 AND 5000`),
    index("announcements_feed_idx").on(t.institutionId, t.createdAt),
    index("announcements_class_idx").on(t.institutionId, t.classId),
  ],
);

/** Which notices a member has seen. Insert-only. */
export const announcementReads = pgTable(
  "announcement_reads",
  {
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    announcementId: uuid("announcement_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "announcement_reads_pk", columns: [t.announcementId, t.membershipId] }),
    foreignKey({
      name: "announcement_reads_announcement_fk",
      columns: [t.institutionId, t.announcementId],
      foreignColumns: [announcements.institutionId, announcements.id],
    }),
    foreignKey({
      name: "announcement_reads_membership_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    index("announcement_reads_member_idx").on(t.institutionId, t.membershipId),
  ],
);

export const GUARDIAN_RELATIONSHIPS = ["MOTHER", "FATHER", "GUARDIAN", "OTHER"] as const;

/**
 * A parent or guardian's read-only window onto one student. Both are ordinary memberships of the
 * same institution. Links are revoked, never deleted; only revoked_at / revoked_by may change.
 */
export const guardianLinks = pgTable(
  "guardian_links",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    guardianMembershipId: uuid("guardian_membership_id").notNull(),
    studentMembershipId: uuid("student_membership_id").notNull(),
    relationship: varchar("relationship", { length: 10 }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    foreignKey({
      name: "guardian_links_guardian_fk",
      columns: [t.institutionId, t.guardianMembershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    foreignKey({
      name: "guardian_links_student_fk",
      columns: [t.institutionId, t.studentMembershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("guardian_links_not_self", sql`${t.guardianMembershipId} <> ${t.studentMembershipId}`),
    check("guardian_links_relationship", sql`${t.relationship} IN ('MOTHER', 'FATHER', 'GUARDIAN', 'OTHER')`),
    check("guardian_links_revoke_pair", sql`${t.revokedBy} IS NULL OR ${t.revokedAt} IS NOT NULL`),
    uniqueIndex("guardian_links_active_key")
      .on(t.institutionId, t.guardianMembershipId, t.studentMembershipId)
      .where(sql`${t.revokedAt} IS NULL`),
    index("guardian_links_guardian_idx").on(t.institutionId, t.guardianMembershipId),
    index("guardian_links_student_idx").on(t.institutionId, t.studentMembershipId),
  ],
);

/**
 * One-time links e-mailed to a person: INVITE (set a first password) and RESET (forgot password).
 * Only a SHA-256 hash of the secret is stored. Like `users`, this table is global (not tenant scoped).
 */
export const accountTokens = pgTable(
  "account_tokens",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 10 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("account_tokens_purpose", sql`${t.purpose} IN ('INVITE', 'RESET')`),
    index("account_tokens_user_idx").on(t.userId, t.purpose),
  ],
);


/**
 * A parent or guardian invited by e-mail to see one student's records. Only a hash of the secret is stored.
 * Accepting needs a sign-in as the invited address, creates the link, and marks the row; rows are never edited otherwise.
 */
export const guardianInvites = pgTable(
  "guardian_invites",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    studentMembershipId: uuid("student_membership_id").notNull(),
    email: text("email").notNull(),
    relationship: varchar("relationship", { length: 10 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "guardian_invites_student_fk",
      columns: [t.institutionId, t.studentMembershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("guardian_invites_relationship", sql`${t.relationship} IN ('MOTHER', 'FATHER', 'GUARDIAN', 'OTHER')`),
    check("guardian_invites_one_outcome", sql`${t.acceptedAt} IS NULL OR ${t.revokedAt} IS NULL`),
    index("guardian_invites_student_idx").on(t.institutionId, t.studentMembershipId),
  ],
);


/**
 * One row each time a fee reminder was e-mailed about a person. It is the cool-down record (nobody is reminded twice in a week)
 * and the proof of what was sent. Append-only: the app role can insert and read, nothing else.
 */
export const feeReminders = pgTable(
  "fee_reminders",
  {
    id: uuid("id").notNull().primaryKey().defaultRandom(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    membershipId: uuid("membership_id").notNull(),
    sentBy: uuid("sent_by").references(() => users.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    recipients: integer("recipients").notNull(),
    /** Per currency, in cents, as e-mailed: {"USD": 5000}. */
    owed: jsonb("owed").notNull(),
  },
  (t) => [
    foreignKey({
      name: "fee_reminders_member_fk",
      columns: [t.institutionId, t.membershipId],
      foreignColumns: [memberships.institutionId, memberships.id],
    }),
    check("fee_reminders_recipients", sql`${t.recipients} BETWEEN 1 AND 20`),
    index("fee_reminders_member_idx").on(t.institutionId, t.membershipId, t.sentAt),
  ],
);
