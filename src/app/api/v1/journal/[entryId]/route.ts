import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { journalLimiter } from "@/lib/utils/rate-limit";
import {
  JOURNAL_COLUMNS,
  JOURNAL_TABLE,
  isEntryId,
  isInactiveOwnerError,
  validateJournalEntry,
} from "@/lib/journal/entry";
import { NO_STORE, journalDbError, requireJournalUser } from "@/lib/journal/route-guard";

type Params = { params: Promise<{ entryId: string }> };

/** Another person's entry and a missing entry give the same answer. */
const NOT_FOUND = "That note could not be found. It may have been deleted.";

/**
 * PATCH /api/v1/journal/:entryId   body { text, prompt?, version }
 * → 200 { entry }   saved; version goes up by one
 * → 409 { error, entry }   the note changed somewhere else since it was opened
 * The update matches id, owner and version together, so two tabs cannot
 * overwrite each other silently.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    assertTrustedOrigin(request);
    const user = await requireJournalUser(request);
    await journalLimiter.check(request, user.id);
    const { entryId } = await params;
    if (!isEntryId(entryId)) throw new ApiError(404, NOT_FOUND);

    const body = await request.json().catch(() => null);
    const checked = validateJournalEntry(body, true);
    if (!checked.ok) throw new ApiError(400, checked.error);
    const { text, prompt, version } = checked.value;

    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from(JOURNAL_TABLE)
      .update({ body: text, prompt_key: prompt, version: version + 1 })
      .eq("id", entryId)
      .eq("user_id", user.id)
      .eq("version", version)
      .select(JOURNAL_COLUMNS)
      .maybeSingle();
    if (isInactiveOwnerError(error)) throw new ApiError(401, "Please sign in to use your journal.");
    if (error) throw journalDbError("journal.update", error);
    if (data) return Response.json({ entry: data }, { headers: NO_STORE });

    const { data: current, error: readError } = await supabase
      .from(JOURNAL_TABLE)
      .select(JOURNAL_COLUMNS)
      .eq("id", entryId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (readError) throw journalDbError("journal.update_check", readError);
    if (!current) throw new ApiError(404, NOT_FOUND);
    return Response.json(
      { error: "This note was changed somewhere else. Copy your text, reopen the note, and try again.", entry: current },
      { status: 409, headers: NO_STORE }
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE /api/v1/journal/:entryId → 200 { deleted: true } */
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    assertTrustedOrigin(request);
    const user = await requireJournalUser(request);
    await journalLimiter.check(request, user.id);
    const { entryId } = await params;
    if (!isEntryId(entryId)) throw new ApiError(404, NOT_FOUND);

    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from(JOURNAL_TABLE)
      .delete()
      .eq("id", entryId)
      .eq("user_id", user.id)
      .select("id");
    if (error) throw journalDbError("journal.delete", error);
    if (!data || data.length === 0) throw new ApiError(404, NOT_FOUND);
    return Response.json({ deleted: true }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
