import { parseHunt, parseHuntRow, parseStop } from "./parse";
import type { SavedHunt, SavedStop } from "./types";

/** The workspace's calls to the hunt API, each answered with a value or a reason that decides what happens next. */

export type FailureKind =
  /** Someone else changed this first: load their version and merge. */
  | "stale"
  /** The hunt is no longer a draft, or is gone, or building access is off. */
  | "locked"
  /** The server refused this value; sending it again won't help. */
  | "refused"
  /** Signed out: trying again only helps after signing in. */
  | "signed-out"
  /** Offline, busy or a server fault: worth trying again. */
  | "unreachable";

export type ApiResult<T> = { ok: true; value: T } | { ok: false; kind: FailureKind; message: string };
export type ContentTable = "locations" | "tasks" | "primers";
type Body = Record<string, unknown>;
export type HuntRowPart = ReturnType<typeof parseHuntRow>;

export interface WorkspaceApi {
  load(): Promise<ApiResult<SavedHunt>>;
  updateHunt(version: string, changes: Body): Promise<ApiResult<HuntRowPart>>;
  createStop(id: string): Promise<ApiResult<SavedStop>>;
  updateStop(id: string, version: string, changes: Body): Promise<ApiResult<SavedStop>>;
  removeStop(id: string, version: string): Promise<ApiResult<null>>;
  /** `expected` is the order this one was made from. Answers each moved stop's new version. */
  reorder(order: string[], expected: string[]): Promise<ApiResult<Record<string, string>>>;
  createRow(table: ContentTable, row: Body): Promise<ApiResult<string>>;
}

export const STALE_CODE = "stale_version";
export const NOT_DRAFT_CODE = "not_a_draft";

const OFFLINE = "Couldn't reach Findamine.";
const isObject = (v: unknown): v is Body => typeof v === "object" && v !== null && !Array.isArray(v);

function failureKind(status: number, code: unknown): FailureKind {
  if (code === STALE_CODE) return "stale";
  if (code === NOT_DRAFT_CODE || status === 403) return "locked";
  if (status === 401) return "signed-out";
  return status >= 500 || status === 429 || status === 408 ? "unreachable" : "refused";
}

async function call<T>(url: string, method: string, body: Body | null, read: (data: Body) => T | null): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    return { ok: false, kind: "unreachable", message: OFFLINE };
  }
  const data: unknown = await res.json().catch(() => null);
  const reply = isObject(data) ? data : {};
  if (!res.ok) {
    const message = typeof reply.error === "string" ? reply.error : `Something went wrong (error ${res.status}).`;
    return { ok: false, kind: failureKind(res.status, reply.code), message };
  }
  const value = read(reply);
  return value === null ? { ok: false, kind: "unreachable", message: "Findamine sent back something unexpected." } : { ok: true, value };
}

const DRAFT_ONLY = { draft_only: true } as const;

export function createWorkspaceApi(huntId: string): WorkspaceApi {
  const hunt = `/api/v1/hunts/${encodeURIComponent(huntId)}`;
  const singular: Record<ContentTable, string> = { locations: "location", tasks: "task", primers: "primer" };
  return {
    load: async () => {
      const result = await call(hunt, "GET", null, (d) => parseHunt(d.hunt));
      // A hunt that has gone missing will not come back by trying again.
      return !result.ok && result.kind === "refused" ? { ...result, kind: "locked" } : result;
    },
    updateHunt: (version, changes) =>
      call(hunt, "PUT", { ...changes, ...DRAFT_ONLY, if_version: version }, (d) => (isObject(d.hunt) ? parseHuntRow(d.hunt) : null)),
    createStop: (id) => call(`${hunt}/finds`, "POST", { id, ...DRAFT_ONLY }, (d) => parseStop(d.find)),
    updateStop: (id, version, changes) =>
      call(`${hunt}/finds/${id}`, "PUT", { ...changes, ...DRAFT_ONLY, if_version: version }, (d) => parseStop(d.find)),
    removeStop: async (id, version) => {
      const query = new URLSearchParams({ if_version: version, draft_only: "true" });
      const result = await call(`${hunt}/finds/${id}?${query}`, "DELETE", null, () => true as const);
      return result.ok ? { ok: true, value: null } : result;
    },
    reorder: (order, expected) =>
      call(`${hunt}/finds/order`, "PUT", { order, expected }, (d) => (isObject(d.versions) ? (d.versions as Record<string, string>) : null)),
    createRow: (table, row) =>
      call(`/api/v1/${table}`, "POST", row, (d) => {
        const created = d[singular[table]];
        const first: unknown = Array.isArray(created) ? created[0] : created;
        if (typeof first === "string") return first;
        return isObject(first) && typeof first.id === "string" ? first.id : null;
      }),
  };
}
