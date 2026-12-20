import type { NextFunction, Request, Response } from "express";
import { isTest } from "../config/env.js";

/**
 * Request logging.
 *
 * One structured line per request with method, path, status, duration and the
 * authenticated user. Slow requests and server errors are raised to a higher
 * level so they stand out. Bodies and headers are never logged, so tokens and
 * personal data cannot leak into logs.
 */

const SLOW_MS = 1500;

function colour(status: number) {
  if (status >= 500) return "\x1b[31m"; // red
  if (status >= 400) return "\x1b[33m"; // yellow
  if (status >= 300) return "\x1b[36m"; // cyan
  return "\x1b[32m"; // green
}

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  if (isTest) return next();

  const started = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    const status = res.statusCode;
    const reset = "\x1b[0m";
    const user = req.user?.id ? ` user=${req.user.role}` : "";

    // Strip query strings from the logged path so search terms stay out of logs.
    const path = req.originalUrl.split("?")[0];

    const line =
      `${colour(status)}${status}${reset} ${req.method.padEnd(6)} ${path} ` +
      `${durationMs.toFixed(1)}ms${user}`;

    if (status >= 500) console.error(`[error]  ${line}`);
    else if (durationMs > SLOW_MS) console.warn(`[slow]   ${line}`);
    else console.log(`[req]    ${line}`);
  });

  next();
}
