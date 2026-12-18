import { z } from "zod";
import { COVER_MAX_KES, COVER_MIN_KES } from "./pricing";
import { COUNTIES, CROPS } from "./wards";

const countyNames = COUNTIES.map((county) => county.name) as [string, ...string[]];
const cropNames = CROPS as [string, ...string[]];

export const createPolicySchema = z.object({
  farmerName: z
    .string()
    .trim()
    .min(2, "Enter the farmer's full name")
    .max(80, "Farmer name is too long"),
  farmerPhone: z
    .string()
    .trim()
    .max(32, "Phone number is too long")
    .optional()
    .or(z.literal("")),
  county: z.enum(countyNames, { message: "Select a supported county" }),
  ward: z.string().trim().min(1, "Select a ward"),
  crop: z.enum(cropNames, { message: "Select a supported crop" }),
  coverKes: z
    .number({ message: "Cover must be a number" })
    .int("Cover must be a whole KES amount")
    .min(COVER_MIN_KES, `Minimum cover is KES ${COVER_MIN_KES}`)
    .max(COVER_MAX_KES, `Maximum cover is KES ${COVER_MAX_KES}`),
});

export type CreatePolicyPayload = z.infer<typeof createPolicySchema>;

export const evaluateSchema = z.object({
  mode: z.enum(["live", "historical", "simulated"], {
    message: "Choose a verdict mode",
  }),
  simulatedRainfallMm: z.number().optional(),
  endDate: z.string().optional(),
});

export type EvaluatePayload = z.infer<typeof evaluateSchema>;

export const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(80, "Name is too long"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address")
    .max(160, "Email is too long"),
  phone: z
    .string()
    .trim()
    .max(32, "Phone number is too long")
    .optional()
    .or(z.literal("")),
  password: z
    .string()
    .min(8, "Use at least 8 characters for your password")
    .max(128, "Password is too long"),
});

export type SignupPayload = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export type LoginPayload = z.infer<typeof loginSchema>;

export function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid request";
  return issue.message || "Invalid request";
}
