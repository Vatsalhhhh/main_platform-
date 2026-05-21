/**
 * Standard JSON response helpers so every endpoint produces the same shape.
 */

import { NextResponse } from "next/server";

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ data }, { status: 200, ...init });
}

export function created<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ data }, { status: 201, ...init });
}

export function accepted<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ data }, { status: 202, ...init });
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

export async function readJson<T = unknown>(req: Request): Promise<T> {
  const ct = req.headers.get("content-type") || "";
  if (!ct.toLowerCase().includes("application/json")) {
    // Throw a typed error so withErrorHandling produces a clean 400.
    const { badRequest } = await import("./errors");
    throw badRequest("Content-Type must be application/json");
  }
  try {
    return (await req.json()) as T;
  } catch {
    const { badRequest } = await import("./errors");
    throw badRequest("Malformed JSON body");
  }
}
