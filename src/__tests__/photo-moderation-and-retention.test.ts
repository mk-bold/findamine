import { describe, it, expect, vi } from "vitest";
import sharp from "sharp";
import { installDouble } from "@/__tests__/support/supabase-double";
import {
  assertImageSafe,
  moderateImageUpload,
  BLOCKED_PHOTO_MESSAGE,
  PHOTO_MODERATION_MODEL,
  type ModerationClient,
} from "@/lib/safety/photo-moderation";
import { cleanupExpiredPlayData, PLAY_DATA_RETENTION_DAYS } from "@/lib/safety/data-retention";

async function tinyImage(): Promise<Buffer> {
  return sharp({
    create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 120, b: 200 } },
  })
    .jpeg()
    .toBuffer();
}

describe("photo moderation", () => {
  it("skips child accounts entirely", async () => {
    const create = vi.fn();
    const res = await moderateImageUpload(await tinyImage(), {
      role: "child",
      client: { moderations: { create } },
    });
    expect(res).toEqual({ checked: false, flagged: false, categories: [] });
    expect(create).not.toHaveBeenCalled();
  });

  it("passes clean photos and blocks flagged photos", async () => {
    const img = await tinyImage();
    const okClient: ModerationClient = {
      moderations: {
        create: vi.fn(async (params) => {
          expect(params.model).toBe(PHOTO_MODERATION_MODEL);
          expect(params.input[0].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
          return { results: [{ flagged: false, categories: { sexual: false } }] };
        }),
      },
    };
    await expect(assertImageSafe(img, { role: "adult", client: okClient })).resolves.toBeUndefined();

    const badClient: ModerationClient = {
      moderations: {
        create: vi.fn(async () => ({
          results: [{ flagged: true, categories: { violence: true, sexual: false } }],
        })),
      },
    };
    await expect(assertImageSafe(img, { role: "teen", client: badClient })).rejects.toThrow(BLOCKED_PHOTO_MESSAGE);
  });

  it("fails open when OpenAI errors or no client is configured", async () => {
    const img = await tinyImage();
    await expect(assertImageSafe(img, { role: "adult" })).resolves.toBeUndefined();
    const errClient: ModerationClient = {
      moderations: {
        create: vi.fn(async () => {
          throw new Error("upstream 503");
        }),
      },
    };
    await expect(assertImageSafe(img, { role: "adult", client: errClient })).resolves.toBeUndefined();
  });
});

describe("COPPA 12-month data retention cleanup", () => {
  it("uses 365 days and scrubs photos and arrival coordinates older than 12 months", async () => {
    expect(PLAY_DATA_RETENTION_DAYS).toBe(365);
    const now = new Date("2027-12-10T12:00:00.000Z");
    const oldDate = "2026-11-01T12:00:00.000Z";
    const recentDate = "2027-06-01T12:00:00.000Z";

    const db = installDouble({
      find_photos: [
        { id: "p-old", storage_ref: "u1/old.jpg", latitude: 40.25, longitude: -111.65, created_at: oldDate },
        { id: "p-new", storage_ref: "u1/new.jpg", latitude: 40.25, longitude: -111.65, created_at: recentDate },
      ],
      find_completions: [
        {
          id: "c-old",
          created_at: oldDate,
          metadata: { arrival_lat: 40.25, arrival_lng: -111.65, arrival_accuracy: 10, score_v2: true },
        },
        {
          id: "c-new",
          created_at: recentDate,
          metadata: { arrival_lat: 40.25, arrival_lng: -111.65, arrival_accuracy: 10 },
        },
      ],
    });
    const removedPaths: string[] = [];
    const client = Object.assign({}, db.client, {
      storage: {
        from: () => ({
          remove: async (paths: string[]) => {
            removedPaths.push(...paths);
            return { data: null, error: null };
          },
        }),
      },
    });

    const result = await cleanupExpiredPlayData(client as never, now);
    expect(result.photosRemoved).toBe(1);
    expect(removedPaths).toEqual(["u1/old.jpg"]);
    expect(db.table("find_photos").find((r) => r.id === "p-old")?.storage_ref).toBeNull();
    expect(db.table("find_photos").find((r) => r.id === "p-new")?.storage_ref).toBe("u1/new.jpg");
    expect(result.arrivalsScrubbed).toBe(1);
    const scrubbedMeta = db.table("find_completions").find((r) => r.id === "c-old")?.metadata as Record<string, unknown>;
    expect(scrubbedMeta.arrival_lat).toBeNull();
    expect(scrubbedMeta.arrival_lng).toBeNull();
    expect(scrubbedMeta.score_v2).toBe(true);
  });
});
