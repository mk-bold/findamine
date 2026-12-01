/**
 * Photos can carry the place they were taken (EXIF GPS), the camera, and the
 * time. Every image upload is decoded and re-encoded here before it is stored,
 * so none of that metadata reaches storage. sharp writes no metadata unless
 * asked (withMetadata/keepExif), so a plain re-encode drops EXIF, GPS, XMP and
 * IPTC. `.rotate()` bakes the EXIF orientation into the pixels first so the
 * photo still shows the right way up.
 *
 * HEIC/HEIF is converted to JPEG when the server can decode it. The bundled
 * sharp build has no HEVC decoder, so most iPhone HEIC files are refused with a
 * 415 asking for a JPEG, PNG or WebP image instead of being stored as-is.
 */

import sharp from "sharp";
import { ApiError } from "@/lib/utils/api-auth";

export const UNREADABLE_IMAGE_MESSAGE = "We couldn't read that photo. Please use a JPEG, PNG or WebP image.";

export type StrippedImage = { buffer: Buffer; mime: string; ext: string };

const SAME_FORMAT: Record<string, { mime: string; ext: string }> = {
  "image/jpeg": { mime: "image/jpeg", ext: "jpg" },
  "image/png": { mime: "image/png", ext: "png" },
  "image/webp": { mime: "image/webp", ext: "webp" },
  "image/gif": { mime: "image/gif", ext: "gif" },
};

const CONVERT_TO_JPEG = new Set(["image/heic", "image/heif"]);

/** True for image types this module can re-encode. */
export function isStrippableImage(mime: string): boolean {
  return mime in SAME_FORMAT || CONVERT_TO_JPEG.has(mime);
}

/**
 * Re-encode an image without its metadata. Keeps the format for JPEG, PNG,
 * WebP and GIF; converts HEIC/HEIF (and everything, when `toJpeg` is set) to
 * JPEG. Throws ApiError 415 when the bytes can't be decoded.
 */
export async function stripImageMetadata(
  input: Buffer | Uint8Array | ArrayBuffer,
  opts: { mime: string; toJpeg?: boolean },
): Promise<StrippedImage> {
  const mime = opts.mime.toLowerCase();
  const toJpeg = opts.toJpeg === true || CONVERT_TO_JPEG.has(mime);
  const target = toJpeg ? SAME_FORMAT["image/jpeg"] : SAME_FORMAT[mime];
  if (!target) throw new ApiError(415, UNREADABLE_IMAGE_MESSAGE);

  const source = input instanceof ArrayBuffer ? Buffer.from(input) : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const animated = mime === "image/gif" && !toJpeg;

  try {
    let img = sharp(source, { failOn: "error", animated });
    if (!animated) img = img.rotate();
    switch (target.mime) {
      case "image/jpeg":
        img = img.jpeg({ quality: 88, mozjpeg: true });
        break;
      case "image/png":
        img = img.png();
        break;
      case "image/webp":
        img = img.webp({ quality: 90 });
        break;
      case "image/gif":
        img = img.gif();
        break;
    }
    const buffer = await img.toBuffer();
    return { buffer, mime: target.mime, ext: target.ext };
  } catch {
    throw new ApiError(415, UNREADABLE_IMAGE_MESSAGE);
  }
}
