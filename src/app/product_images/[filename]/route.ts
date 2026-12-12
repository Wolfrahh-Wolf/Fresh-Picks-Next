/**
 * GET /product_images/[filename]
 *
 * Safely serve product images from public/product_images/.
 *
 * Security (F14):
 * - path.resolve() + startsWith() to prevent path traversal
 * - Extension whitelist: .jpg, .jpeg, .png, .gif, .webp
 * - Content-Type matched to file extension
 *
 * Responses:
 * - 200 with image bytes + correct Content-Type
 * - 400 for bad extension or path traversal attempt
 * - 404 for missing file
 */

import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

export const runtime = "nodejs";

// ── Constants ────────────────────────────────────────────────

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

// ── Helpers ──────────────────────────────────────────────────

function getPublicImageDir(): string {
  return path.resolve(process.cwd(), "public", "product_images");
}

function getExtension(filename: string): string {
  const lastDot = filename.lastIndexOf(".");
  if (lastDot === -1) return "";
  return filename.slice(lastDot).toLowerCase();
}

// ── Handler ──────────────────────────────────────────────────

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> }
) {
  const { filename } = await params;

  // ── 1. Validate extension (reject unknown types) ──────────
  const ext = getExtension(filename);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return NextResponse.json(
      { status: "ERROR", message: `Unsupported file extension: ${ext}` },
      { status: 400 }
    );
  }

  // ── 2. Resolve to absolute path ───────────────────────────
  const imageDir = getPublicImageDir();
  const resolvedPath = path.resolve(imageDir, filename);

  // ── 3. Path traversal check ───────────────────────────────
  // Ensure the resolved path starts with the image directory
  // (path.resolve normalizes `..` but we must verify the result)
  if (!resolvedPath.startsWith(imageDir + path.sep) && resolvedPath !== imageDir) {
    return NextResponse.json(
      { status: "ERROR", message: "Access denied" },
      { status: 400 }
    );
  }

  // ── 4. Read and serve the file ────────────────────────────
  try {
    const fileBuffer = await fs.readFile(resolvedPath);
    return new Response(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPES[ext],
        "Cache-Control": "public, max-age=31536000, immutable", // 1 year cache for static images
      },
    });
  } catch {
    // File not found or permission error
    return NextResponse.json(
      { status: "ERROR", message: "Image not found" },
      { status: 404 }
    );
  }
}
