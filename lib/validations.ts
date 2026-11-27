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
