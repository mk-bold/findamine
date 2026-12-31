import { parseArgs } from "node:util";

/** The command line of scripts/import-hunt.mjs. */

export const USAGE = `Usage:
  node scripts/import-hunt.mjs <hunt.json>
      Checks the file and shows what would be written. Touches no database.
  node scripts/import-hunt.mjs <hunt.json> --write --owner <user id> --project-ref <ref>
      Creates or updates the draft in that Supabase project, through the Supabase CLI's login.
  node scripts/import-hunt.mjs <hunt.json> --write --owner <user id> --local-db <postgres url>
      The same, in a scratch database on this computer.`;

export type ImportTarget =
  | { kind: "project"; ref: string; host: string }
  | { kind: "local"; url: string; host: string };

export type ImportOptions =
  | { mode: "dry-run"; file: string }
  | { mode: "write"; file: string; ownerId: string; target: ImportTarget };

export type ParseArgsResult = { ok: true; options: ImportOptions } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PROJECT_REF = /^[a-z]{20}$/;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Only this computer, and no query string: "?host=" there would point the connection elsewhere. */
function localTarget(url: string): ImportTarget | null {
  if (!URL.canParse(url)) return null;
  const { protocol, hostname, host, search } = new URL(url);
  const local = /^postgres(ql)?:$/.test(protocol) && LOCAL_HOSTS.includes(hostname) && search === "";
  return local ? { kind: "local", url, host } : null;
}

function readTarget(ref: string | undefined, localDb: string | undefined): ImportTarget | string {
  if (ref !== undefined && localDb !== undefined) return "Give --project-ref or --local-db, not both.";
  if (localDb !== undefined) {
    return localTarget(localDb) ?? "--local-db must be a postgresql:// address on localhost, with nothing after a question mark.";
  }
  if (ref === undefined || !PROJECT_REF.test(ref)) {
    return "Writing needs --project-ref with the 20-letter ref of the Supabase project, typed out. There is no default.";
  }
  return { kind: "project", ref, host: `db.${ref}.supabase.co` };
}

export function parseImportArgs(argv: readonly string[]): ParseArgsResult {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        write: { type: "boolean", default: false },
        owner: { type: "string" },
        "project-ref": { type: "string" },
        "local-db": { type: "string" },
      },
    });
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1) return refuse("Give exactly one hunt file.");
  const file = positionals[0];
  const { write, owner, "project-ref": ref, "local-db": localDb } = values;
  if (!write) {
    return owner === undefined && ref === undefined && localDb === undefined
      ? { ok: true, options: { mode: "dry-run", file } }
      : refuse("Add --write to write, or leave out --owner, --project-ref and --local-db for a dry run.");
  }
  if (owner === undefined || !UUID.test(owner)) return refuse("Writing needs --owner with the user id (a UUID) the draft will belong to.");
  const target = readTarget(ref, localDb);
  return typeof target === "string" ? refuse(target) : { ok: true, options: { mode: "write", file, ownerId: owner, target } };
}
