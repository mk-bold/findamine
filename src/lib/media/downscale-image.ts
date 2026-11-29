/**
 * Shrinks a picked photo before upload.
 *
 * A phone camera photo is usually 3-6 MB, over the avatars bucket's 2 MB
 * limit (migration 077), so the web file input would fail for most people.
 * Redrawing onto a canvas and re-encoding as JPEG also drops EXIF metadata
 * (including GPS) before the picture leaves the device.
 *
 * If the browser can't decode the file (e.g. HEIC outside Safari), the
 * original is returned and the server's type/size checks give the message.
 */

/** Width/height scaled to fit inside a max x max square, never upscaled. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0) || !(max > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** JPEG file name for the re-encoded image. */
export function jpegName(name: string): string {
  const base = (name || "photo").replace(/\.[^./\\]*$/, "") || "photo";
  return `${base}.jpg`;
}

export async function downscaleImage(file: File, max = 512, quality = 0.85): Promise<File> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
    if (!width || !height) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return blob ? new File([blob], jpegName(file.name), { type: "image/jpeg" }) : file;
  } finally {
    bitmap.close?.();
  }
}
