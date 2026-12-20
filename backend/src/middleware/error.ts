import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";
import { isProd } from "../config/env.js";

export function notFoundHandler(req: Request, res: Response) {
  res
    .status(404)
    .json({
      error: {
        code: "NOT_FOUND",
        message: `Route not found: ${req.method} ${req.path}`,
      },
    });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.flatten(),
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target =
        (err.meta?.target as string[] | undefined)?.join(", ") ?? "field";
      return res.status(409).json({
        error: {
          code: "DUPLICATE",
          message: `A record with this ${target} already exists`,
        },
      });
    }
    if (err.code === "P2025") {
      return res
        .status(404)
        .json({ error: { code: "NOT_FOUND", message: "Record not found" } });
    }
    if (err.code === "P2003") {
      return res.status(409).json({
        error: {
          code: "RELATION_CONFLICT",
          message:
            "This record is referenced by other data and cannot be changed",
        },
      });
    }
  }

  console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  return res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: isProd
        ? "An unexpected error occurred"
        : err instanceof Error
          ? err.message
          : "Unexpected error",
    },
  });
}
