/**
 * Lightweight structured logger.
 *
 * We intentionally do not pull in Pino/Winston here to keep the edge runtime
 * footprint small. Output is JSON lines so logs are aggregator-friendly
 * (Vercel Logs, CloudWatch, Datadog, etc.).
 *
 * Never log secrets, full request bodies of auth endpoints, or PII without
 * an explicit redaction pass.
 */

type Level = "debug" | "info" | "warn" | "error";

type LogFields = Record<string, unknown>;

const LEVEL_RANK: Record<Level, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const MIN_LEVEL: Level =
  (process.env.LOG_LEVEL as Level) ||
  (process.env.NODE_ENV === "production" ? "info" : "debug");

function shouldLog(level: Level): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[MIN_LEVEL];
}

function redact(fields: LogFields): LogFields {
  const out: LogFields = {};
  for (const [k, v] of Object.entries(fields)) {
    const key = k.toLowerCase();
    if (
      key.includes("password") ||
      key.includes("token") ||
      key.includes("secret") ||
      key.includes("authorization") ||
      key.includes("apikey") ||
      key.includes("api_key")
    ) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = v;
    }
  }
  return out;
}

function emit(level: Level, msg: string, fields?: LogFields) {
  if (!shouldLog(level)) return;
  const record = {
    ts: new Date().toISOString(),
    level,
    msg,
    ...(fields ? redact(fields) : {}),
  };
  const line = JSON.stringify(record);
  if (level === "error") {
    // eslint-disable-next-line no-console
    console.error(line);
  } else if (level === "warn") {
    // eslint-disable-next-line no-console
    console.warn(line);
  } else {
    // eslint-disable-next-line no-console
    console.log(line);
  }
}

export const logger = {
  debug: (msg: string, fields?: LogFields) => emit("debug", msg, fields),
  info: (msg: string, fields?: LogFields) => emit("info", msg, fields),
  warn: (msg: string, fields?: LogFields) => emit("warn", msg, fields),
  error: (msg: string, fields?: LogFields) => emit("error", msg, fields),
  child: (base: LogFields) => ({
    debug: (msg: string, fields?: LogFields) =>
      emit("debug", msg, { ...base, ...(fields || {}) }),
    info: (msg: string, fields?: LogFields) =>
      emit("info", msg, { ...base, ...(fields || {}) }),
    warn: (msg: string, fields?: LogFields) =>
      emit("warn", msg, { ...base, ...(fields || {}) }),
    error: (msg: string, fields?: LogFields) =>
      emit("error", msg, { ...base, ...(fields || {}) }),
  }),
};
