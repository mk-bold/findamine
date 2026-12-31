/** Runs SQL through the repo's own Supabase CLI, so no database password or extra driver is needed. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../../node_modules/supabase/dist/supabase.js", import.meta.url));
const TIMEOUT_MS = 120_000;

/**
 * @param {{ kind: "project", ref: string } | { kind: "local", url: string }} target
 * @returns {string[]}
 */
function connection(target) {
  return target.kind === "project"
    ? ["--linked", "--project-ref", target.ref]
    : ["--db-url", `${target.url}?sslmode=disable`];
}

/**
 * @param {{ kind: "project", ref: string } | { kind: "local", url: string }} target
 * @returns {(sql: string) => Promise<Array<Record<string, unknown>>>}
 */
export function supabaseQuery(target) {
  return async (sql) => {
    // A file, not an argument: a hunt is longer than Windows allows on a command line.
    const dir = mkdtempSync(join(tmpdir(), "hunt-import-"));
    try {
      const file = join(dir, "query.sql");
      writeFileSync(file, sql, { mode: 0o600 });
      const args = [CLI, "db", "query", ...connection(target), "--output", "json", "--agent", "no", "--file", file];
      const run = spawnSync(process.execPath, args, { encoding: "utf8", timeout: TIMEOUT_MS });
      if (run.error) throw run.error;
      if (run.status !== 0) throw new Error(run.stderr.trim() || `The Supabase CLI stopped with code ${run.status}.`);
      // A statement that returns no rows prints its command tag ("DO") instead of JSON.
      const out = run.stdout.trim();
      return out.startsWith("[") ? JSON.parse(out) : [];
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
