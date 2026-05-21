/**
 * Shared error types and HTTP response helpers.
 *
 * The cardinal rule: clients see safe, generic messages. Detailed reasoning
 * (stack, upstream payload, internal codes) is logged server-side.
 */

import { NextResponse } from "next/server";
import { logger } from "./logger";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INTERNAL_ERROR";

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  INTERNAL_ERROR: 500,
};

export class ApiError extends Error {
  code: ApiErrorCode;
  status: number;
  // `safe` is what we are willing to send to the client.
  safe: { code: ApiErrorCode; message: string; details?: unknown };
  // `internal` is for logs only.
  internal?: unknown;

  constructor(
    code: ApiErrorCode,
    safeMessage: string,
    opts?: { details?: unknown; internal?: unknown },
  ) {
    super(safeMessage);
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.safe = { code, message: safeMessage, details: opts?.details };
    this.internal = opts?.internal;
  }
}

export function badRequest(message: string, details?: unknown) {
  return new ApiError("BAD_REQUEST", message, { details });
}
export function unauthorized(message = "Authentication required") {
  return new ApiError("UNAUTHORIZED", message);
}
export function forbidden(message = "Access denied") {
  return new ApiError("FORBIDDEN", message);
}
export function notFound(message = "Resource not found") {
  return new ApiError("NOT_FOUND", message);
}
export function conflict(message: string, details?: unknown) {
  return new ApiError("CONFLICT", message, { details });
}
export function rateLimited(message = "Too many requests") {
  return new ApiError("RATE_LIMITED", message);
}
export function upstreamError(message = "Upstream service error", internal?: unknown) {
  return new ApiError("UPSTREAM_ERROR", message, { internal });
}
export function internalError(internal?: unknown) {
  return new ApiError("INTERNAL_ERROR", "An unexpected error occurred", { internal });
}

/**
 * Wrap a route handler so thrown ApiError instances produce safe JSON
 * responses and everything else becomes a 500 with no leakage.
 */
export function withErrorHandling<
  Args extends unknown[],
  R extends Response | NextResponse,
>(handler: (...args: Args) => Promise<R>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      if (err instanceof ApiError) {
        logger.warn("api_error", {
          code: err.code,
          status: err.status,
          message: err.safe.message,
          internal: err.internal,
        });
        return NextResponse.json(
          { error: err.safe },
          { status: err.status },
        );
      }
      logger.error("unhandled_error", {
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      return NextResponse.json(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "An unexpected error occurred",
          },
        },
        { status: 500 },
      );
    }
  };
}
