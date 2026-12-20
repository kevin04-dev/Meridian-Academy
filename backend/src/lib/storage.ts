import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { env } from "../config/env.js";
import { badRequest } from "./errors.js";

/**
 * Private file storage. Files are written outside any public static directory
 * and are only served through authorized API endpoints.
 */
export const UPLOAD_ROOT = path.resolve(process.cwd(), env.UPLOAD_DIR);

export const ALLOWED_MIME: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "application/epub+zip": [".epub"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/msword": [".doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
    ".docx",
  ],
  "text/plain": [".txt"],
};

export function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

export interface StoredFile {
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * Validates and stores an uploaded file. Validation checks the declared MIME
 * type, the extension, and the file signature (magic bytes) where applicable.
 */
export function storeFile(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  folder: string,
): StoredFile {
  const maxBytes = env.MAX_UPLOAD_MB * 1024 * 1024;
  if (buffer.length > maxBytes)
    throw badRequest(`File exceeds the ${env.MAX_UPLOAD_MB}MB limit`);
  if (buffer.length === 0) throw badRequest("File is empty");

  const ext = path.extname(originalName).toLowerCase();
  const allowedExts = ALLOWED_MIME[mimeType];
  if (!allowedExts) throw badRequest(`Unsupported file type: ${mimeType}`);
  if (!allowedExts.includes(ext))
    throw badRequest(`File extension ${ext} does not match its content type`);

  // Magic-byte checks for the formats we accept.
  const head = buffer.subarray(0, 8);
  if (
    mimeType === "application/pdf" &&
    head.subarray(0, 5).toString() !== "%PDF-"
  ) {
    throw badRequest("File is not a valid PDF");
  }
  if (
    mimeType === "application/epub+zip" &&
    !(head[0] === 0x50 && head[1] === 0x4b)
  ) {
    throw badRequest("File is not a valid EPUB archive");
  }
  if (mimeType === "image/png" && !(head[0] === 0x89 && head[1] === 0x50)) {
    throw badRequest("File is not a valid PNG image");
  }
  if (mimeType === "image/jpeg" && !(head[0] === 0xff && head[1] === 0xd8)) {
    throw badRequest("File is not a valid JPEG image");
  }

  const safeFolder = folder.replace(/[^a-z0-9/_-]/gi, "");
  const dir = path.join(UPLOAD_ROOT, safeFolder);
  ensureDir(dir);

  const key = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(dir, key), buffer);

  return {
    storageKey: path.posix.join(safeFolder, key),
    fileName: path.basename(originalName).slice(0, 200),
    mimeType,
    sizeBytes: buffer.length,
  };
}

/** Resolves a storage key to an absolute path, refusing traversal attempts. */
export function resolveStoredPath(storageKey: string): string {
  const full = path.resolve(UPLOAD_ROOT, storageKey);
  if (!full.startsWith(UPLOAD_ROOT)) throw badRequest("Invalid storage key");
  return full;
}

export function fileExists(storageKey: string): boolean {
  try {
    return fs.existsSync(resolveStoredPath(storageKey));
  } catch {
    return false;
  }
}

export function deleteStoredFile(storageKey: string) {
  try {
    const full = resolveStoredPath(storageKey);
    if (fs.existsSync(full)) fs.unlinkSync(full);
  } catch {
    /* ignore */
  }
}
