import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { journalLimiter } from "@/lib/utils/rate-limit";
import {
  JOURNAL_COLUMNS,
  JOURNAL_MAX_ENTRIES,
  JOURNAL_PAGE_SIZE,
  JOURNAL_TABLE,
  isInactiveOwnerError,
  validateJournalEntry,
} from "@/lib/journal/entry";
import { NO_STORE, journalDbError, requireJournalUser } from "@/lib/journal/route-guard";

/**
 * GET /api/v1/journal?before=<updated_at ISO time>
 * → 200 { entries: JournalEntry[], next_before: string | null }
 * The caller's own entries, most recently edited first. Nobody else's entries
 * are reachable: every query is filtered by the caller's users.id.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireJournalUser(request);
    const before = request.nextUrl.searchParams.get("before");
    if (before !== null && Number.isNaN(Date.parse(before))) {
      throw new ApiError(400, "That page of your journal could not be found.");
    }
    const supabase = await createSupabaseServiceClient();
    let query = supabase
      .from(JOURNAL_TABLE)
      .select(JOURNAL_COLUMNS)
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(JOURNAL_PAGE_SIZE);
    if (before) query = query.lt("updated_at", new Date(before).toISOString());
    const { data, error } = await query;
    if (error) throw journalDbError("journal.list", error);
    const entries = data ?? [];
    const nextBefore = entries.length === JOURNAL_PAGE_SIZE ? entries[entries.length - 1].updated_at : null;
    return Response.json({ entries, next_before: nextBefore }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * POST /api/v1/journal   body { text, prompt? }  (prompt: index into JOURNAL_PROMPTS)
 * → 201 { entry }
 * The owner is always the caller; the body cannot name one.
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await requireJournalUser(request);
    await journalLimiter.check(request, user.id);

    const body = await request.json().catch(() => null);
    const checked = validateJournalEntry(body);
    if (!checked.ok) throw new ApiError(400, checked.error);

    const supabase = await createSupabaseServiceClient();
    const { count, error: countError } = await supabase
      .from(JOURNAL_TABLE)
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);
    if (countError) throw journalDbError("journal.count", countError);
    if ((count ?? 0) >= JOURNAL_MAX_ENTRIES) {
      throw new ApiError(409, `Your journal is full (${JOURNAL_MAX_ENTRIES} notes). Delete a note to add a new one.`);
    }

    const { data, error } = await supabase
      .from(JOURNAL_TABLE)
      .insert({ user_id: user.id, body: checked.value.text, prompt_key: checked.value.prompt })
      .select(JOURNAL_COLUMNS)
      .single();
    if (isInactiveOwnerError(error)) throw new ApiError(401, "Please sign in to use your journal.");
    if (error || !data) throw journalDbError("journal.create", error);
    return Response.json({ entry: data }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
