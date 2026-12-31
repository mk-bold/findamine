import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { BUILDER_GRANTABLE_ROLES } from "@/lib/hunts/builder-rules";
import { safeSearchTerm, userSearchFilter } from "../users/search";

const ROUTE = "/api/v1/admin/hunt-builders";
const FAILED = "Couldn't load hunt building access. Please try again.";
const PAGE_SIZE = 50;
const SEARCH_LIMIT = 20;
const NO_STORE = { "Cache-Control": "private, no-store" };
const PERSON = "id, display_name, email, role, status";
const GRANT = "user_id, source, granted_at, revoked_at";

type Db = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

interface GrantRow {
  user_id: string;
  source: string;
  granted_at: string;
  revoked_at: string | null;
}

const grantOf = ({ source, granted_at, revoked_at }: GrantRow) => ({ source, granted_at, revoked_at });

/** Accounts matching a name or email that could hold access, with the grant each has (or null). */
async function searchPeople(supabase: Db, term: string) {
  const { data: people, error } = await supabase
    .from("users")
    .select(PERSON)
    .is("deleted_at", null)
    .in("role", [...BUILDER_GRANTABLE_ROLES])
    .or(userSearchFilter(term))
    .order("display_name", { ascending: true })
    .limit(SEARCH_LIMIT);
  if (error) throw internalError(ROUTE, error, FAILED);
  const rows = (people ?? []) as { id: string }[];
  if (rows.length === 0) return [];

  const { data: grants, error: grantsError } = await supabase
    .from("hunt_builder_grants")
    .select(GRANT)
    .in("user_id", rows.map((p) => p.id));
  if (grantsError) throw internalError(ROUTE, grantsError, FAILED);
  const byUser = new Map(((grants ?? []) as GrantRow[]).map((g) => [g.user_id, grantOf(g)]));
  return rows.map((person) => ({ ...person, grant: byUser.get(person.id) ?? null }));
}

/**
 * GET /api/v1/admin/hunt-builders (admins only)
 *   ?q=      accounts matching a name or email, with or without access
 *   ?page=   otherwise: everyone who has or had a grant, newest first
 * → { people: [{ id, display_name, email, role, status, grant }], total, page, page_size }
 *
 * Admins and researchers are not listed: they always have access.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, "admin");

    const { searchParams } = new URL(request.url);
    const supabase = await createSupabaseServiceClient();

    const term = safeSearchTerm(searchParams.get("q") ?? "");
    if (term) {
      const people = await searchPeople(supabase, term);
      return Response.json(
        { people, total: people.length, page: 1, page_size: SEARCH_LIMIT },
        { headers: NO_STORE }
      );
    }

    const page = Math.max(Number.parseInt(searchParams.get("page") ?? "1", 10) || 1, 1);
    const from = (page - 1) * PAGE_SIZE;
    const { data, error, count } = await supabase
      .from("hunt_builder_grants")
      .select(`${GRANT}, person:users!user_id(${PERSON})`, { count: "exact" })
      .order("granted_at", { ascending: false })
      .order("user_id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw internalError(ROUTE, error, FAILED);

    const people = ((data ?? []) as unknown as (GrantRow & { person: Record<string, unknown> | null })[]).flatMap(
      (row) => (row.person ? [{ ...row.person, grant: grantOf(row) }] : [])
    );
    return Response.json({ people, total: count ?? people.length, page, page_size: PAGE_SIZE }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
