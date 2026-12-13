import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { JOURNAL_COLUMNS, JOURNAL_MAX_ENTRIES, JOURNAL_PROMPTS, JOURNAL_TABLE } from "@/lib/journal/entry";
import { NO_STORE, journalDbError, requireJournalUser } from "@/lib/journal/route-guard";

/**
 * GET /api/v1/journal/export → a JSON file of every note the caller owns.
 * The owner downloads it directly; nothing is emailed or stored, and research
 * exports never read this table.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireJournalUser(request);
    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from(JOURNAL_TABLE)
      .select(JOURNAL_COLUMNS)
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(JOURNAL_MAX_ENTRIES);
    if (error) throw journalDbError("journal.export", error);

    const exportedAt = new Date().toISOString();
    const file = {
      exported_at: exportedAt,
      notes: (data ?? []).map((entry) => ({
        written: entry.created_at,
        last_edited: entry.updated_at,
        question: entry.prompt_key === null ? null : JOURNAL_PROMPTS[entry.prompt_key] ?? null,
        note: entry.body,
      })),
    };
    return new Response(JSON.stringify(file, null, 2), {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="findamine-journal-${exportedAt.slice(0, 10)}.json"`,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
