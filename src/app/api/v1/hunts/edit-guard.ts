import { ApiError } from "@/lib/utils/api-auth";
import { NOT_DRAFT_CODE, STALE_CODE } from "@/lib/hunts/workspace/api";

/**
 * Two optional conditions a hunt edit may carry, used by the builder
 * workspace. A request that names neither behaves as it always has.
 *
 *   if_version   the row's updated_at the edit was based on. When the row has
 *                changed since, nothing is written and the reply is a 409 the
 *                workspace answers by loading the newer version.
 *   draft_only   refuse once the hunt is no longer a draft. The hunt page only
 *                edits drafts; a workspace left open in another tab must not
 *                keep saving into a hunt that has been submitted since.
 */
export interface EditGuard {
  version: string | null;
  draftOnly: boolean;
}

/** Postgres timestamps as the API returns them, e.g. 2026-12-31T10:00:00.123456+00:00. */
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function parseVersion(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !TIMESTAMP_RE.test(value)) throw new ApiError(400, "if_version must be a timestamp");
  return value;
}

export function editGuardFrom(body: unknown): EditGuard {
  const source = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return { version: parseVersion(source.if_version), draftOnly: source.draft_only === true };
}

export function editGuardFromQuery(params: URLSearchParams): EditGuard {
  return { version: parseVersion(params.get("if_version")), draftOnly: params.get("draft_only") === "true" };
}

/** The refusal to send when the edit is for drafts only and the hunt isn't one, or null. */
export function notDraftResponse(guard: EditGuard, status: string): Response | null {
  if (!guard.draftOnly || status === "draft") return null;
  return Response.json(
    { error: "This hunt has been submitted, so it can't be edited here. Unpublish it first.", code: NOT_DRAFT_CODE },
    { status: 409 }
  );
}

export function staleResponse(): Response {
  return Response.json(
    { error: "This was changed somewhere else. Load the newer version first.", code: STALE_CODE },
    { status: 409 }
  );
}
