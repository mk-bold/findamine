import { vi } from "vitest";

/**
 * A tiny in-memory stand-in for the service client: enough of the PostgREST
 * builder for the sign-in and sign-up code, with the unique keys that matter
 * on `users`. It lets a test assert what is stored, not which calls were made.
 */
export type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string; code?: string } | null };

const UNIQUE: Record<string, string[]> = { users: ["auth_id", "email"], user_profiles: ["user_id"] };

export interface FakeAuthUser {
  id: string;
  email?: string;
  email_confirmed_at?: string | null;
  app_metadata?: Row;
  user_metadata?: Row;
  identities?: { provider: string; identity_data?: Row }[];
}

export function createFakeDb(seed: Record<string, Row[]> = {}, authUsers: FakeAuthUser[] = []) {
  const tables: Record<string, Row[]> = Object.fromEntries(
    Object.entries(seed).map(([name, rows]) => [name, rows.map((r) => ({ ...r }))])
  );
  const auth = new Map(authUsers.map((u) => [u.id, u]));
  /** Set `failures["users.select"]` to make that operation return an error. */
  const failures: Record<string, string | undefined> = {};
  let nextId = 1;

  function from(table: string) {
    const rows = () => (tables[table] ??= []);
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: Row[] = [];
    const filters: ((r: Row) => boolean)[] = [];

    function run(): Result {
      const failure = failures[`${table}.${op}`];
      if (failure) return { data: null, error: { message: failure } };
      const matches = (r: Row) => filters.every((f) => f(r));
      if (op === "insert" || op === "upsert") {
        for (const row of payload) {
          const clash = (UNIQUE[table] ?? []).some(
            (k) => row[k] != null && rows().some((r) => r[k] === row[k])
          );
          if (clash && op === "insert") return { data: null, error: { message: "duplicate key", code: "23505" } };
        }
        if (op === "upsert") {
          const key = UNIQUE[table]?.[0];
          tables[table] = rows().filter((r) => !key || !payload.some((p) => p[key] === r[key]));
        }
        const added = payload.map((r) => ({ id: `${table}-${nextId++}`, deleted_at: null, ...r }));
        rows().push(...added);
        return { data: added, error: null };
      }
      const hit = rows().filter(matches);
      if (op === "delete") tables[table] = rows().filter((r) => !matches(r));
      if (op === "update") {
        const changed = hit.map((r) => ({ ...r, ...payload[0] }));
        tables[table] = rows().map((r) => changed[hit.indexOf(r)] ?? r);
        return { data: changed, error: null };
      }
      return { data: hit.map((r) => ({ ...r })), error: null };
    }
    function one(): Result {
      const result = run();
      return { ...result, data: Array.isArray(result.data) ? result.data[0] ?? null : null };
    }

    const start = (kind: typeof op) => (value?: Row | Row[]) => {
      op = kind;
      payload = value === undefined ? [] : Array.isArray(value) ? value : [value];
      return q;
    };
    const q = {
      select: () => q,
      order: () => q,
      limit: () => q,
      insert: start("insert"),
      upsert: start("upsert"),
      update: start("update"),
      delete: start("delete"),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      ilike: (k: string, v: string) => {
        const wanted = v.replace(/\\(.)/g, "$1").toLowerCase();
        filters.push((r) => String(r[k] ?? "").toLowerCase() === wanted);
        return q;
      },
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      single: async () => one(),
      maybeSingle: async () => one(),
      then: (ok: (r: Result) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  }

  const deleteUser = vi.fn(async (id: string) => {
    auth.delete(id);
    tables.users = (tables.users ?? []).filter((r) => r.auth_id !== id);
    return { error: null };
  });
  const getUserById = vi.fn(async (id: string) => ({ data: { user: auth.get(id) ?? null }, error: null }));

  return { client: { from, auth: { admin: { deleteUser, getUserById } } }, tables, auth, failures };
}
