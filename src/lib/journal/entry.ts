/**
 * Discovery journal: input rules, the release flag and who may keep a journal.
 * Design and privacy contract: docs/DISCOVERY_JOURNAL_DESIGN.md.
 */
export const JOURNAL_MAX_CHARACTERS = 4000;
export const JOURNAL_PROMPTS = [
  "What did you notice?",
  "What are you curious about?",
  "What would you like to explore next?",
] as const;

/** Entries shown per page of the list. */
export const JOURNAL_PAGE_SIZE = 50;
/** Entries one person may keep, so a script cannot fill the table. */
export const JOURNAL_MAX_ENTRIES = 500;
export const JOURNAL_TABLE = "journal_entries";
export const JOURNAL_COLUMNS = "id, body, prompt_key, version, created_at, updated_at";

export type JournalPromptKey = 0 | 1 | 2;
export type JournalEntryInput = { text: string; prompt: JournalPromptKey | null };
export type JournalUpdateInput = JournalEntryInput & { version: number };
export type JournalEntry = {
  id: string;
  body: string;
  prompt_key: number | null;
  version: number;
  created_at: string;
  updated_at: string;
};
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * The release flag. Off unless the deployment sets FINDAMINE_JOURNAL_ENABLED=1,
 * which must wait until migration 097 is applied, deletion and export are
 * verified, and the privacy notice covers the journal.
 */
export function isJournalEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.FINDAMINE_JOURNAL_ENABLED === "1";
}

/** Roles that may keep a server-stored journal in the first release. */
const JOURNAL_ROLES = new Set(["teen", "adult", "parent", "teacher", "hunt_creator", "admin", "researcher"]);

/**
 * Child accounts (under 13) are excluded until parental consent for this use
 * is designed and reviewed: free text from a child is personal information
 * under COPPA. Missing or unknown roles are excluded too (fail closed).
 */
export function mayKeepJournal(role: string | null | undefined): boolean {
  return typeof role === "string" && JOURNAL_ROLES.has(role);
}

const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Keep the player's exact words; reject invalid input instead of truncating it. */
export function validateJournalEntry(input: unknown, update: true): Result<JournalUpdateInput>;
export function validateJournalEntry(input: unknown, update?: false): Result<JournalEntryInput>;
export function validateJournalEntry(input: unknown, update = false): Result<JournalEntryInput | JournalUpdateInput> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Enter your journal note and try again." };
  }
  const fields = input as Record<string, unknown>;
  const allowed = update ? ["text", "prompt", "version"] : ["text", "prompt"];
  if (Object.keys(fields).some((key) => !allowed.includes(key))) {
    return { ok: false, error: "The journal note contains an unexpected field." };
  }
  if (typeof fields.text !== "string" || !fields.text.trim() || fields.text.includes("\0") ||
      UNPAIRED_SURROGATE.test(fields.text)) {
    return { ok: false, error: "Enter your journal note and try again." };
  }
  // PostgreSQL char_length counts Unicode code points, not UTF-16 code units.
  if (Array.from(fields.text).length > JOURNAL_MAX_CHARACTERS) {
    return { ok: false, error: `Keep your note to ${JOURNAL_MAX_CHARACTERS} characters or fewer.` };
  }
  let prompt: JournalPromptKey | null = null;
  if (fields.prompt !== undefined && fields.prompt !== null) {
    if (!Number.isInteger(fields.prompt) || (fields.prompt as number) < 0 ||
        (fields.prompt as number) >= JOURNAL_PROMPTS.length) {
      return { ok: false, error: "Choose one of the listed questions, or none." };
    }
    prompt = fields.prompt as JournalPromptKey;
  }
  if (update) {
    if (!Number.isSafeInteger(fields.version) || (fields.version as number) < 1) {
      return { ok: false, error: "This note needs to be reopened before it can be saved." };
    }
    return { ok: true, value: { text: fields.text, prompt, version: fields.version as number } };
  }
  return { ok: true, value: { text: fields.text, prompt } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isEntryId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** The database refused a write because the account was deleted mid-request. */
export function isInactiveOwnerError(error: { message?: string; hint?: string } | null | undefined): boolean {
  return Boolean(error && (error.hint === "journal_owner_inactive" || error.message?.includes("journal owner is not an active account")));
}

/** The table is not there yet (migration 097 not applied). */
export function isMissingJournalTable(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
