import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { ApiError } from "@/lib/utils/api-auth";
import { stripImageMetadata, isStrippableImage, UNREADABLE_IMAGE_MESSAGE } from "@/lib/media/strip-image-metadata";

/**
 * Uploaded photos are re-encoded without EXIF (camera, time, GPS) before they
 * are stored. Every image here is generated in the test; nothing is a real photo.
 */

const base = () => sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 1, g: 2, b: 3 } } });

// A 40x20 JPEG that says "rotate 90 degrees" and carries a camera make in EXIF.
const TAGGED_JPEG = await base()
  .withExif({ IFD0: { Make: "TestCam" } })
  .withMetadata({ orientation: 6 })
  .jpeg()
  .toBuffer();

async function expectUnreadable(p: Promise<unknown>) {
  const err = await p.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).statusCode).toBe(415);
  expect((err as ApiError).message).toBe(UNREADABLE_IMAGE_MESSAGE);
}

describe("stripImageMetadata", () => {
  it("the fixture really carries EXIF and an orientation", async () => {
    const meta = await sharp(TAGGED_JPEG).metadata();
    expect(meta.orientation).toBe(6);
    expect(meta.exif?.toString("latin1")).toContain("TestCam");
  });

  it("drops EXIF from a JPEG and bakes the orientation into the pixels", async () => {
    const out = await stripImageMetadata(TAGGED_JPEG, { mime: "image/jpeg" });
    expect(out.mime).toBe("image/jpeg");
    expect(out.ext).toBe("jpg");
    const meta = await sharp(out.buffer).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation ?? 1).toBe(1);
    expect(out.buffer.toString("latin1")).not.toContain("TestCam");
    expect([meta.width, meta.height]).toEqual([20, 40]);
  });

  it("keeps a PNG as a PNG", async () => {
    const png = await base().png().toBuffer();
    const out = await stripImageMetadata(png, { mime: "image/png" });
    expect(out).toMatchObject({ mime: "image/png", ext: "png" });
    expect((await sharp(out.buffer).metadata()).format).toBe("png");
  });

  it("converts to JPEG when asked", async () => {
    const png = await base().png().toBuffer();
    const out = await stripImageMetadata(png, { mime: "image/png", toJpeg: true });
    expect(out).toMatchObject({ mime: "image/jpeg", ext: "jpg" });
    expect((await sharp(out.buffer).metadata()).format).toBe("jpeg");
  });

  it("accepts an ArrayBuffer, as File.arrayBuffer() returns", async () => {
    const copy = new Uint8Array(TAGGED_JPEG).buffer;
    const out = await stripImageMetadata(copy, { mime: "image/jpeg" });
    expect((await sharp(out.buffer).metadata()).exif).toBeUndefined();
  });

  it("refuses bytes that are not an image with a 415", async () => {
    await expectUnreadable(stripImageMetadata(Buffer.from("not an image at all"), { mime: "image/jpeg" }));
  });

  it("refuses a type it can't re-encode with a 415", async () => {
    await expectUnreadable(stripImageMetadata(TAGGED_JPEG, { mime: "application/pdf" }));
  });

  it("only claims image types it can re-encode", () => {
    expect(isStrippableImage("image/jpeg")).toBe(true);
    expect(isStrippableImage("image/heic")).toBe(true);
    expect(isStrippableImage("audio/mpeg")).toBe(false);
    expect(isStrippableImage("video/mp4")).toBe(false);
  });
});
