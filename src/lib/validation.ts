/**
 * Validation helpers built on Zod.
 *
 * Centralizing parse-or-throw logic ensures every API endpoint produces a
 * consistent 400 shape and never reflects raw user input back into errors.
 */

import { z, ZodSchema, ZodError } from "zod";
import { badRequest } from "./errors";

export function parseBody<T>(schema: ZodSchema<T>, data: unknown): T {
  try {
    return schema.parse(data);
  } catch (err) {
    if (err instanceof ZodError) {
      throw badRequest("Invalid request body", {
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    throw err;
  }
}

export function parseQuery<T>(schema: ZodSchema<T>, url: URL): T {
  const obj: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    obj[k] = v;
  });
  try {
    return schema.parse(obj);
  } catch (err) {
    if (err instanceof ZodError) {
      throw badRequest("Invalid query parameters", {
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    throw err;
  }
}

// Common reusable primitives
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email address")
  .max(254);

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password too long");

export const provinceCodeSchema = z
  .string()
  .length(2)
  .regex(/^[A-Z]{2}$/, "Province code must be 2 uppercase letters");

export const gidSchema = z
  .string()
  .regex(
    /^gid:\/\/shopify\/[A-Za-z]+\/\d+$/,
    "Must be a valid Shopify GID",
  );

export const positiveIntSchema = z.coerce.number().int().positive();
export const nonNegativeNumberSchema = z.coerce.number().nonnegative();
