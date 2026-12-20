export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(
    status: number,
    message: string,
    code = "ERROR",
    details?: unknown,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message = "Invalid request", details?: unknown) =>
  new AppError(400, message, "BAD_REQUEST", details);
export const unauthorized = (message = "Authentication required") =>
  new AppError(401, message, "UNAUTHORIZED");
export const forbidden = (
  message = "You do not have permission to perform this action",
) => new AppError(403, message, "FORBIDDEN");
export const notFound = (message = "Record not found") =>
  new AppError(404, message, "NOT_FOUND");
export const conflict = (
  message = "This action conflicts with existing data",
) => new AppError(409, message, "CONFLICT");
export const unprocessable = (
  message = "Validation failed",
  details?: unknown,
) => new AppError(422, message, "VALIDATION_ERROR", details);
