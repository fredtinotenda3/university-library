import { z } from "zod";
import { parseMoney } from "@/lib/money";

const memberNumber = z
  .string()
  .trim()
  .min(3, "Enter your student or staff number")
  .max(32, "That number is too long")
  .regex(/^[A-Za-z0-9][A-Za-z0-9\-\/ ]*$/, "Use letters, numbers, - or / only");

export const signUpSchema = z.object({
  fullName: z.string().trim().min(3, "Enter your full name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  memberNumber,
  idDocumentPath: z.string().trim().min(1, "Upload your ID card").max(500),
  password: z
    .string()
    .min(8, "Use at least 8 characters")
    .max(72, "Use at most 72 characters"),
});

/** A signed-in person asking to join another institution. */
export const requestMembershipSchema = z.object({
  institutionSlug: z.string().trim().toLowerCase().min(2).max(63).regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/),
  memberNumber,
  idDocumentPath: z.string().trim().min(1, "Upload your ID card").max(500),
});
export type RequestMembershipInput = z.infer<typeof requestMembershipSchema>;

export const switchInstitutionSchema = z.object({ institutionId: z.string().uuid("Choose an institution") });

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  password: z.string().min(1, "Enter your password").max(72),
});

const assetPath = z
  .string()
  .trim()
  .min(1, "Required")
  .max(500)
  .refine((v) => v.startsWith("/") || /^https:\/\//.test(v), "Upload a file");

export const bookSchema = z.object({
  title: z.string().trim().min(2).max(100),
  description: z.string().trim().min(10).max(1000),
  author: z.string().trim().min(2).max(100),
  genre: z.string().trim().min(2).max(50),
  rating: z.coerce.number().int().min(1).max(5),
  totalCopies: z.coerce.number().int().min(1).lte(10000),
  coverUrl: assetPath,
  coverColor: z
    .string()
    .trim()
    .regex(/^#[0-9A-F]{6}$/i, "Pick a colour"),
  videoUrl: assetPath,
  summary: z.string().trim().min(10).max(5000),
});

export const uuidSchema = z.string().uuid();
export const reviewSchema = z.object({
  membershipId: uuidSchema,
  decision: z.enum(["APPROVED", "REJECTED"]),
});
export const roleSchema = z.object({
  membershipId: uuidSchema,
  role: z.enum(["MEMBER", "TEACHER", "LIBRARIAN", "BURSAR", "ADMIN"]),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type BookFormValues = z.infer<typeof bookSchema>;

/* ----------------------------- institutions ----------------------------- */

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const INSTITUTION_TYPES = ["HIGH_SCHOOL", "COLLEGE", "UNIVERSITY"] as const;
export const INSTITUTION_TYPE_LABEL: Record<(typeof INSTITUTION_TYPES)[number], string> = {
  HIGH_SCHOOL: "High school",
  COLLEGE: "College",
  UNIVERSITY: "University",
};

/** Same rule as the database check `institutions_slug_format`. */
export const institutionSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Use at least 2 characters")
  .max(63, "Use at most 63 characters")
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, "Use lowercase letters, numbers and hyphens only");

export const institutionSettingsSchema = z.object({
  name: z.string().trim().min(2, "Enter the institution name").max(120, "That name is too long"),
  type: z.enum(INSTITUTION_TYPES),
  timezone: z.string().trim().min(1).max(64).refine(isTimeZone, "Choose a valid time zone"),
  loanDays: z.coerce.number().int("Whole days only").min(1, "At least 1 day").max(120, "At most 120 days"),
  maxActiveLoans: z.coerce.number().int("Whole numbers only").min(1, "At least 1").max(50, "At most 50"),
});

export const newInstitutionSchema = institutionSettingsSchema.extend({ slug: institutionSlugSchema });

export type InstitutionSettingsInput = z.infer<typeof institutionSettingsSchema>;
export type NewInstitutionInput = z.infer<typeof newInstitutionSchema>;

/* ----------------------------- Academics ----------------------------------- */

/** HTML forms send "" for an empty field; treat that as "not provided". */
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "That date does not exist");

export const academicYearSchema = z
  .object({
    name: z.string().trim().min(2, "Enter a name, for example 2026").max(100),
    startDate: isoDate,
    endDate: isoDate,
    isCurrent: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()),
  })
  .refine((v) => v.endDate > v.startDate, { path: ["endDate"], message: "The end date must be after the start date" });

export const subjectSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Enter a short code, for example MATH101")
    .max(32)
    .regex(/^[A-Z0-9][A-Z0-9._-]*$/, "Use letters, numbers, dot, dash or underscore"),
  name: z.string().trim().min(2, "Enter the subject name").max(255),
});

const optionalUuid = z.preprocess(blankToUndefined, z.string().uuid("Invalid selection").optional());

export const classSchema = z.object({
  name: z.string().trim().min(2, "Enter a class name, for example Form 1A").max(255),
  academicYearId: z.string().uuid("Choose an academic year"),
  subjectId: optionalUuid,
  teacherMembershipId: optionalUuid,
  capacity: z.preprocess(
    blankToUndefined,
    z.coerce.number().int("Whole number").min(1, "At least 1").max(2000, "At most 2000").optional(),
  ),
});
export type ClassInput = z.output<typeof classSchema>;

export const classUpdateSchema = classSchema.pick({ teacherMembershipId: true, capacity: true }).extend({
  classId: z.string().uuid(),
});

export const enrolSchema = z.object({ classId: z.string().uuid(), membershipId: z.string().uuid("Choose a person") });
export const idSchema = z.object({ id: z.string().uuid() });

export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "LATE", "EXCUSED"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const attendanceSchema = z.object({
  classId: z.string().uuid(),
  date: isoDate,
  entries: z
    .array(
      z.object({
        membershipId: z.string().uuid(),
        status: z.enum(ATTENDANCE_STATUSES),
        note: z.preprocess(blankToUndefined, z.string().trim().max(255, "Notes are limited to 255 characters").optional()),
      }),
    )
    .min(1, "There is nobody to mark")
    .max(500, "Too many people in one save"),
});
export type AttendanceInput = z.output<typeof attendanceSchema>;

export const ASSESSMENT_KINDS = ["TEST", "EXAM", "ASSIGNMENT"] as const;
export const ASSESSMENT_KIND_LABEL: Record<(typeof ASSESSMENT_KINDS)[number], string> = {
  TEST: "Test",
  EXAM: "Exam",
  ASSIGNMENT: "Assignment",
};

/** At most two decimal places (matches numeric(6,2)). */
const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

export const assessmentSchema = z.object({
  classId: z.string().uuid(),
  title: z.string().trim().min(2, "Enter a title, for example Term 1 Test").max(255),
  kind: z.enum(ASSESSMENT_KINDS),
  maxScore: z.coerce
    .number({ invalid_type_error: "Enter the maximum score" })
    .gt(0, "Must be above 0")
    .max(1000, "At most 1000")
    .refine(twoDecimals, "At most 2 decimal places"),
  weight: z.coerce.number().int("Whole number").min(1, "At least 1").max(100, "At most 100"),
  heldOn: z.preprocess(blankToUndefined, isoDate.optional()),
});

export const marksSchema = z.object({
  assessmentId: z.string().uuid(),
  entries: z
    .array(
      z.object({
        membershipId: z.string().uuid(),
        // Blank = no mark.
        score: z.preprocess(
          (v) => (v === "" || v === undefined || v === null ? null : v),
          z.coerce.number().min(0, "Marks cannot be negative").max(1000).refine(twoDecimals, "At most 2 decimal places").nullable(),
        ),
      }),
    )
    .min(1, "There is nobody to mark")
    .max(500, "Too many people in one save"),
});
export type MarksInput = z.output<typeof marksSchema>;

export const publishSchema = z.object({
  assessmentId: z.string().uuid(),
  published: z.preprocess((v) => v === true || v === "true", z.boolean()),
});

export const gradeScaleSchema = z.object({ scale: z.string().max(1000, "That is too long") });

/* ----------------------------- Timetable ----------------------------------- */

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the time format HH:MM, for example 08:30");

export const slotSchema = z
  .object({
    classId: z.string().uuid(),
    weekday: z.coerce.number().int().min(1, "Choose a day").max(7, "Choose a day"),
    startTime: hhmm,
    endTime: hhmm,
    room: z.preprocess(blankToUndefined, z.string().trim().max(60, "Room names are limited to 60 characters").optional()),
  })
  .refine((v) => v.endTime > v.startTime, { path: ["endTime"], message: "The end time must be after the start time" });
export type SlotInput = z.output<typeof slotSchema>;

/* ------------------------------- Fees -------------------------------------- */

const currencyEnum = z.enum(["USD", "ZWG"], { message: "Choose a currency" });

/** Amount typed as "12.50"; becomes integer cents. */
const moneyField = z
  .string()
  .transform((s, ctx) => {
    const cents = parseMoney(s);
    if (cents === null || cents > 1_000_000_000) {
      ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero, with at most 2 decimals (for example 150.00)" });
      return z.NEVER;
    }
    return cents;
  });

const feeTitle = z.string().trim().min(2, "Enter what the fee is for, for example Term 1 tuition").max(120);
const optionalDate = z.preprocess(blankToUndefined, isoDate.optional());

export const billClassSchema = z.object({
  classId: z.string().uuid("Choose a class"),
  title: feeTitle,
  currency: currencyEnum,
  amount: moneyField,
  dueDate: optionalDate,
});

export const chargeSchema = z.object({
  membershipId: z.string().uuid("Choose a person"),
  title: feeTitle,
  currency: currencyEnum,
  amount: moneyField,
  dueDate: optionalDate,
});

export const PAYMENT_METHOD_LABEL = { CASH: "Cash", ECOCASH: "EcoCash", BANK: "Bank transfer", CARD: "Card", OTHER: "Other" } as const;

export const paymentSchema = z.object({
  membershipId: z.string().uuid("Choose a person"),
  currency: currencyEnum,
  amount: moneyField,
  method: z.enum(["CASH", "ECOCASH", "BANK", "CARD", "OTHER"], { message: "Choose how it was paid" }),
  reference: z.preprocess(blankToUndefined, z.string().trim().max(80, "References are limited to 80 characters").optional()),
  receivedOn: isoDate,
});

export const voidSchema = z.object({
  id: z.string().uuid(),
  reason: z.string().trim().min(3, "Give a short reason (at least 3 characters)").max(255),
});

/* ---------------------------- Announcements -------------------------------- */

export const announcementSchema = z.object({
  /** Empty = everyone in the institution (administrators only). */
  classId: z.preprocess(blankToUndefined, z.string().uuid("Invalid selection").optional()),
  title: z.string().trim().min(2, "Enter a title").max(150, "Titles are limited to 150 characters"),
  body: z.string().trim().min(1, "Write the notice").max(5000, "Notices are limited to 5000 characters"),
  /** Also e-mail it to everyone it is for. Off unless ticked. */
  emailNotice: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()),
});
export const feeReminderSchema = z.object({
  overdueOnly: z.preprocess((v) => v === true || v === "true", z.boolean()),
});

/* ------------------------------ Guardians ---------------------------------- */

export const GUARDIAN_RELATIONSHIP_LABEL = { MOTHER: "Mother", FATHER: "Father", GUARDIAN: "Guardian", OTHER: "Other" } as const;

export const guardianLinkSchema = z.object({
  guardianMembershipId: z.string().uuid("Choose the parent or guardian"),
  studentMembershipId: z.string().uuid("Choose the student"),
  relationship: z.enum(["MOTHER", "FATHER", "GUARDIAN", "OTHER"], { message: "Choose the relationship" }),
});

export const guardianInviteSchema = z.object({
  studentMembershipId: z.string().uuid("Choose the student"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  fullName: z.string().trim().max(255).optional(),
  relationship: z.enum(["MOTHER", "FATHER", "GUARDIAN", "OTHER"], { message: "Choose the relationship" }),
});
export const acceptInviteSchema = z.object({
  institutionId: z.string().uuid(),
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

/* ---------------------------- Password reset ------------------------------- */

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email").max(254) });

export const resetPasswordSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "This link is not valid"),
    password: z.string().min(8, "Use at least 8 characters").max(72, "Use at most 72 characters"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The two passwords do not match" });

/* ------------------------------ Bulk import -------------------------------- */

export const importSchema = z.object({
  csv: z.string().min(1, "Choose a file or paste the rows").max(200_000, "The file is too large. Split it into smaller files."),
  commit: z.boolean(),
});

/* ---------------------------- Data protection ------------------------------ */

export const eraseMemberSchema = z.object({
  membershipId: z.string().uuid(),
  reason: z.string().trim().min(3, "Say why (at least 3 characters)").max(200),
});
export const deleteAccountSchema = z.object({
  password: z.string().min(1, "Enter your password").max(72),
  confirm: z.literal("DELETE", { message: "Type DELETE to confirm" }),
});

/* ---------------------- Edit and delete (milestone 15) --------------------- */

const rowId = z.string().uuid();

export const academicYearUpdateSchema = z
  .object({
    id: rowId,
    name: z.string().trim().min(2, "Enter a name, for example 2026").max(100),
    startDate: isoDate,
    endDate: isoDate,
  })
  .refine((v) => v.endDate > v.startDate, { path: ["endDate"], message: "The end date must be after the start date" });

export const subjectUpdateSchema = subjectSchema.extend({ id: rowId });

export const classRenameSchema = z.object({
  id: rowId,
  name: z.string().trim().min(2, "Enter a class name, for example Form 1A").max(255),
  subjectId: optionalUuid,
});

export const assessmentUpdateSchema = assessmentSchema.omit({ classId: true }).extend({ id: rowId });

export const announcementUpdateSchema = z.object({
  id: rowId,
  title: z.string().trim().min(2, "Enter a title").max(150, "Titles are limited to 150 characters"),
  body: z.string().trim().min(1, "Write the notice").max(5000, "Notices are limited to 5000 characters"),
});

export const slotUpdateSchema = z
  .object({
    id: rowId,
    weekday: z.coerce.number().int().min(1, "Choose a day").max(7, "Choose a day"),
    startTime: hhmm,
    endTime: hhmm,
    room: z.preprocess(blankToUndefined, z.string().trim().max(60, "Room names are limited to 60 characters").optional()),
  })
  .refine((v) => v.endTime > v.startTime, { path: ["endTime"], message: "The end time must be after the start time" });

export const guardianRelationshipSchema = z.object({
  id: rowId,
  relationship: z.enum(["MOTHER", "FATHER", "GUARDIAN", "OTHER"], { message: "Choose the relationship" }),
});

export const addMemberSchema = z.object({
  fullName: z.string().trim().min(3, "Name must be at least 3 characters").max(120, "Name is too long"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  memberNumber: z.string().trim().min(3, "ID number must be at least 3 characters").max(32, "ID number is too long"),
  role: z.enum(["MEMBER", "TEACHER"], { message: "Choose a role" }),
});

export const memberUpdateSchema = z.object({
  membershipId: rowId,
  fullName: z.string().trim().min(3, "Name must be at least 3 characters").max(120, "Name is too long"),
  memberNumber: z
    .string()
    .trim()
    .min(3, "ID number must be at least 3 characters")
    .max(32, "ID number is too long")
    .regex(/^[A-Za-z0-9][A-Za-z0-9\-\/ ]*$/, "ID number may use letters, numbers, - or / only"),
});

export const memberActiveSchema = z.object({
  membershipId: rowId,
  active: z.preprocess((v) => v === true || v === "true", z.boolean()),
});
