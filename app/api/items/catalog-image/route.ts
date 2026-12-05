// ============================================================================
// API Route: POST /api/items/catalog-image
// Persistent Vercel Blob upload for Items & Pricing product images.
// ============================================================================

import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { getCurrentSession } from "@/lib/auth";
import {
  ALLOWED_QUOTATION_IMAGE_MIME_TYPES,
  CATALOG_IMAGE_PATH_PREFIX,
  MAX_QUOTATION_IMAGE_BYTES,
  detectImageFormatFromBytes,
  getBlobReadWriteToken,
  validateCatalogBlobImageUrl,
  type AllowedQuotationImageMimeType,
} from "@/lib/blob";

function isExtensionMatchingMime(
  filename: string,
  mimeType: AllowedQuotationImageMimeType
): boolean {
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx === -1) return false;
  const ext = filename.slice(dotIdx).toLowerCase();
  if (mimeType === "image/png") return ext === ".png";
  if (mimeType === "image/jpeg") return ext === ".jpg" || ext === ".jpeg";
  return false;
}

export async function POST(request: NextRequest) {
  // 1. Authenticate user
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json(
      { error: "Authentication required. Please sign in." },
      { status: 401 }
    );
  }

  // 2. Authorize only SUPER_ADMIN and ADMIN
  if (session.role !== "SUPER_ADMIN" && session.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Access denied. You do not have permission to upload catalog images." },
      { status: 403 }
    );
  }

  // 3. Parse multipart form data
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "No file selected." },
      { status: 400 }
    );
  }

  // 4. Validate uploaded file existence
  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File) || fileEntry.size === 0) {
    return NextResponse.json(
      { error: "No file selected." },
      { status: 400 }
    );
  }

  // 5. Enforce maximum upload size (4 MB)
  if (fileEntry.size > MAX_QUOTATION_IMAGE_BYTES) {
    return NextResponse.json(
      { error: "Image is too large (4 MB maximum)." },
      { status: 413 }
    );
  }

  // 6. Validate declared MIME type & extension
  const declaredMime = fileEntry.type as AllowedQuotationImageMimeType;
  if (!ALLOWED_QUOTATION_IMAGE_MIME_TYPES.includes(declaredMime)) {
    return NextResponse.json(
      { error: "Unsupported image format. Only JPEG and PNG are allowed." },
      { status: 400 }
    );
  }

  if (fileEntry.name && !isExtensionMatchingMime(fileEntry.name, declaredMime)) {
    return NextResponse.json(
      { error: "Unsupported image format. File extension does not match MIME type." },
      { status: 400 }
    );
  }

  // 7. Validate actual image binary signature (magic bytes)
  let bytes: Uint8Array;
  try {
    const buffer = await fileEntry.arrayBuffer();
    bytes = new Uint8Array(buffer);
  } catch (err) {
    console.error(
      "[Catalog Image Upload] Failed to read file:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to read uploaded image." },
      { status: 400 }
    );
  }

  if (bytes.byteLength === 0) {
    return NextResponse.json(
      { error: "No file selected." },
      { status: 400 }
    );
  }

  if (bytes.byteLength > MAX_QUOTATION_IMAGE_BYTES) {
    return NextResponse.json(
      { error: "Image is too large (4 MB maximum)." },
      { status: 413 }
    );
  }

  const detectedMime = detectImageFormatFromBytes(bytes);
  if (!detectedMime || detectedMime !== declaredMime) {
    return NextResponse.json(
      { error: "Invalid image file signature. Only valid JPEG and PNG images are allowed." },
      { status: 400 }
    );
  }

  // 8. Verify Vercel Blob storage token (server-side only)
  const blobToken = getBlobReadWriteToken();
  if (!blobToken) {
    console.error("[Catalog Image Upload] BLOB_READ_WRITE_TOKEN is not configured.");
    return NextResponse.json(
      { error: "Vercel Blob storage is not configured (BLOB_READ_WRITE_TOKEN missing)." },
      { status: 500 }
    );
  }

  // 9. Upload validated image bytes to persistent Vercel Blob storage
  const extension = detectedMime === "image/png" ? "png" : "jpg";
  const pathname = `${CATALOG_IMAGE_PATH_PREFIX}${crypto.randomUUID()}.${extension}`;

  let blobUrl: string;
  let blobPathname: string;
  try {
    const blob = await put(pathname, Buffer.from(bytes), {
      access: "public",
      contentType: detectedMime,
      token: blobToken,
      addRandomSuffix: false,
    });
    const validatedUrl = blob?.url ? validateCatalogBlobImageUrl(blob.url) : null;
    if (!validatedUrl || !validatedUrl.valid) {
      throw new Error(
        validatedUrl && !validatedUrl.valid
          ? validatedUrl.error
          : "Invalid URL returned by Vercel Blob."
      );
    }
    blobUrl = validatedUrl.url;
    blobPathname = blob.pathname || pathname;
  } catch (err) {
    console.error(
      "[Catalog Image Upload] Vercel Blob upload failed:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to upload product image to persistent storage." },
      { status: 502 }
    );
  }

  return NextResponse.json(
    {
      url: blobUrl,
      pathname: blobPathname,
      contentType: detectedMime,
      size: bytes.byteLength,
    },
    { status: 200 }
  );
}
