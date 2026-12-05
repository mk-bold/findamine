import OpenAI from "openai";
import sharp from "sharp";
import { ApiError } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";

/**
 * Automated image safety check using OpenAI's free moderation model
 * (`omni-moderation-latest`). Used for hunt cover images, creator hunt media,
 * and teen/adult uploaded photos before anyone else sees them.
 *
 * Children under 13 never upload photos (their photos stay on the device), and
 * `role === "child"` is refused here as an extra guard.
 *
 * Fails open when `OPENAI_API_KEY` is unset, in test mode without an injected
 * client, or if OpenAI errors/times out so an upstream outage never breaks play.
 */

export const PHOTO_MODERATION_MODEL = "omni-moderation-latest";
const MAX_MODERATION_EDGE_PX = 1024;
const MODERATION_TIMEOUT_MS = 8_000;

export const BLOCKED_PHOTO_MESSAGE =
  "That photo couldn't be uploaded because it didn't pass our safety check. Choose a different photo.";

export interface ModerationClient {
  moderations: {
    create: (params: {
      model: string;
      input: Array<{ type: "image_url"; image_url: { url: string } }>;
    }) => Promise<{ results?: Array<{ flagged?: boolean; categories?: Record<string, boolean> }> }>;
  };
}

export interface PhotoModerationOptions {
  role?: string | null;
  client?: ModerationClient | null;
  apiKey?: string | null;
}

export interface PhotoModerationOutcome {
  checked: boolean;
  flagged: boolean;
  categories: string[];
}

async function prepareForModeration(input: Buffer | ArrayBuffer): Promise<string> {
  const jpeg = await sharp(Buffer.from(input as ArrayBuffer))
    .rotate()
    .resize(MAX_MODERATION_EDGE_PX, MAX_MODERATION_EDGE_PX, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

export async function moderateImageUpload(
  bytes: Buffer | ArrayBuffer,
  options: PhotoModerationOptions = {}
): Promise<PhotoModerationOutcome> {
  if (options.role === "child") {
    return { checked: false, flagged: false, categories: [] };
  }

  const key = options.apiKey === undefined ? process.env.OPENAI_API_KEY : options.apiKey;
  const client =
    options.client !== undefined
      ? options.client
      : process.env.NODE_ENV === "test" || !key
        ? null
        : (new OpenAI({ apiKey: key, timeout: MODERATION_TIMEOUT_MS, maxRetries: 1 }) as unknown as ModerationClient);

  if (!client) {
    return { checked: false, flagged: false, categories: [] };
  }

  try {
    const dataUrl = await prepareForModeration(bytes);
    const response = await client.moderations.create({
      model: PHOTO_MODERATION_MODEL,
      input: [{ type: "image_url", image_url: { url: dataUrl } }],
    });
    const first = response.results?.[0];
    const flagged = first?.flagged === true;
    const categories = first?.categories
      ? Object.entries(first.categories)
          .filter(([, hit]) => hit === true)
          .map(([name]) => name)
      : [];
    return { checked: true, flagged, categories };
  } catch (err) {
    logger.warn("photo_moderation.unavailable", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { checked: false, flagged: false, categories: [] };
  }
}

/** Rejects flagged photos with HTTP 400 before they reach storage. */
export async function assertImageSafe(
  bytes: Buffer | ArrayBuffer,
  options: PhotoModerationOptions = {}
): Promise<void> {
  const result = await moderateImageUpload(bytes, options);
  if (result.flagged) {
    logger.warn("photo_moderation.flagged", { categories: result.categories });
    throw new ApiError(400, BLOCKED_PHOTO_MESSAGE);
  }
}
