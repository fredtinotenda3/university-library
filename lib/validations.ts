import { z } from "zod";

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
  role: z.enum(["MEMBER", "LIBRARIAN", "ADMIN"]),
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
