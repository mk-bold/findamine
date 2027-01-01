import { NextRequest } from "next/server";
import { z } from "zod";
import { hasCreatorPro } from "@/lib/billing/creator-pro";
import { requireHuntBuilder } from "@/lib/hunts/builder-access";
import { loadWalks } from "@/lib/hunts/walk-store";
import { MAX_AI_STOPS, MAX_IDEA, MIN_AI_STOPS } from "@/lib/hunts/workspace/ai-writing";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";
import { parseHunt } from "@/lib/hunts/workspace/parse";
import type { Draft } from "@/lib/hunts/workspace/types";
import { writeHunt } from "@/lib/services/hunt-writer";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { huntDraftLimiter } from "@/lib/utils/rate-limit";
import { notDraftResponse } from "../../edit-guard";

const ROUTE = "/api/v1/hunts/[id]/ai-writing";

const Body = z.object({ idea: z.string().max(MAX_IDEA, `Keep the idea under ${MAX_IDEA} characters.`), keep: z.boolean() });

/**
 * POST: have AI write a draft hunt's words from its places and the builder's
 * notes. Part of Creator Pro. It saves nothing: the builder puts the reply
 * into the draft, where it can be undone.
 *
 * Body: { idea, keep }. Reply: { writing }.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireHuntBuilder(await getAuthUser(request));
    if (!canUseHuntWorkspace(user)) throw new ApiError(404, "Not found");
    if (!(await hasCreatorPro(user))) throw new ApiError(403, "Writing with AI is part of Creator Pro.");

    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "That request isn't right.");

    const db = await createSupabaseServiceClient();
    const { data: row, error } = await db
      .from("hunts")
      .select("*, finds(*, locations(*), tasks(*), primers(*))")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw internalError(ROUTE, error);
    if (!row) throw new ApiError(404, "Hunt not found");
    if (row.created_by !== user.id && !["admin", "researcher"].includes(user.role)) throw new ApiError(403, "You can only edit your own hunts");
    const notDraft = notDraftResponse({ version: null, draftOnly: true }, row.status);
    if (notDraft) return notDraft;

    const finds = ((row.finds ?? []) as Array<{ deleted_at: string | null; sort_order: number }>)
      .filter((f) => !f.deleted_at)
      .sort((a, b) => a.sort_order - b.sort_order);
    const saved = parseHunt({ ...row, finds });
    if (!saved) throw new ApiError(400, "Part of this hunt is in an old format, so it can't be written here.");
    const draft: Draft = { hunt: saved.hunt, stops: saved.stops.map((s) => s.value) };
    if (draft.stops.length < MIN_AI_STOPS || draft.stops.length > MAX_AI_STOPS) {
      throw new ApiError(400, `Writing with AI works on hunts of ${MIN_AI_STOPS} to ${MAX_AI_STOPS} stops.`);
    }
    const unnamed = draft.stops.findIndex((s) => !s.place.name.trim());
    if (unnamed >= 0) throw new ApiError(400, `Name the place at stop ${unnamed + 1} first.`);

    const walks = await loadWalks(db, [saved.id]).catch((err) => {
      throw internalError(ROUTE, err);
    });
    // Counted last, so a refusal never uses up one of the day's tries.
    await huntDraftLimiter.check(request, user.id);
    const notes = new Map([...walks.values()].map((w) => [w.findId, w.notes]));
    return Response.json({ writing: await writeHunt({ draft, notes, ...parsed.data }, saved) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Longer than two attempts of HUNT_WRITER_TIMEOUT_MS. */
export const maxDuration = 300;
