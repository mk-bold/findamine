"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  JOURNAL_MAX_CHARACTERS,
  JOURNAL_PROMPTS,
  type JournalEntry,
} from "@/lib/journal/entry";

const fieldClass =
  "mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30";
const labelClass = "block text-[15px] font-semibold text-gray-900";

type Draft = { id: string | null; version: number; text: string; prompt: number | null };
const EMPTY: Draft = { id: null, version: 1, text: "", prompt: null };

async function readError(res: Response): Promise<string> {
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : "Something went wrong. Please try again.";
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * The list of notes and one editor. A failed save keeps the text in the
 * editor with the error, and never says "Saved". Nothing is stored on the
 * device.
 */
export function JournalView({ allowed }: { allowed: boolean }) {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const textId = useId();
  const promptId = useId();

  const load = useCallback(async () => {
    setLoadState("loading");
    try {
      const res = await fetch("/api/v1/journal", { cache: "no-store" });
      if (!res.ok) throw new Error(await readError(res));
      const data = (await res.json()) as { entries: JournalEntry[] };
      setEntries(data.entries);
      setLoadState("ready");
    } catch {
      setLoadState("failed");
    }
  }, []);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  if (!allowed) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-6">
        <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-themed-text text-balance">My Journal</h1>
        <p className="mt-3 text-[15px] text-gray-700">
          The journal isn&apos;t available for this account yet.
        </p>
      </main>
    );
  }

  const characters = Array.from(draft.text).length;
  const tooLong = characters > JOURNAL_MAX_CHARACTERS;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !draft.text.trim() || tooLong) return;
    setSaving(true);
    setStatus(null);
    try {
      const editing = draft.id !== null;
      const res = await fetch(editing ? `/api/v1/journal/${draft.id}` : "/api/v1/journal", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editing
            ? { text: draft.text, prompt: draft.prompt, version: draft.version }
            : { text: draft.text, prompt: draft.prompt }
        ),
      });
      if (!res.ok) {
        setStatus({ kind: "error", text: `Not saved. ${await readError(res)}` });
        return;
      }
      const { entry } = (await res.json()) as { entry: JournalEntry };
      setEntries((list) => [entry, ...list.filter((e) => e.id !== entry.id)]);
      setDraft(EMPTY);
      setStatus({ kind: "ok", text: "Saved." });
    } catch {
      setStatus({ kind: "error", text: "Not saved. Check your connection and try again. Your text is still here." });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    setStatus(null);
    try {
      const res = await fetch(`/api/v1/journal/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        setStatus({ kind: "error", text: `Not deleted. ${await readError(res)}` });
        return;
      }
      setEntries((list) => list.filter((e) => e.id !== id));
      if (draft.id === id) setDraft(EMPTY);
      setStatus({ kind: "ok", text: "Deleted." });
    } catch {
      setStatus({ kind: "error", text: "Not deleted. Check your connection and try again." });
    } finally {
      setConfirmDelete(null);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-themed-text text-balance">My Journal</h1>
      <p className="mt-2 text-[15px] text-gray-700">
        A private place for what you noticed and what you wonder about. Only you can read it. It
        doesn&apos;t change your score.
      </p>

      <form onSubmit={save} className="mt-5 space-y-4 rounded-2xl border border-gray-200 bg-white p-4" noValidate>
        <div>
          <label htmlFor={promptId} className={labelClass}>
            A question to think about <span className="font-normal">(optional)</span>
          </label>
          <select
            id={promptId}
            className={fieldClass}
            value={draft.prompt === null ? "" : String(draft.prompt)}
            onChange={(e) => setDraft({ ...draft, prompt: e.target.value === "" ? null : Number(e.target.value) })}
          >
            <option value="">No question</option>
            {JOURNAL_PROMPTS.map((prompt, i) => (
              <option key={prompt} value={i}>
                {prompt}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={textId} className={labelClass}>
            {draft.id ? "Edit your note" : "New note"}
          </label>
          <textarea
            id={textId}
            rows={6}
            className={fieldClass}
            value={draft.text}
            aria-describedby={`${textId}-help`}
            aria-invalid={tooLong || undefined}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          />
          <p id={`${textId}-help`} className={`mt-1 text-sm ${tooLong ? "text-red-700" : "text-gray-500"}`}>
            {`${characters} / ${JOURNAL_MAX_CHARACTERS} characters. Please don't write your address or phone number.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving || !draft.text.trim() || tooLong}>
            {saving ? "Saving..." : draft.id ? "Save changes" : "Save note"}
          </Button>
          {draft.id && (
            <Button variant="ghost" onClick={() => { setDraft(EMPTY); setStatus(null); }}>
              Cancel
            </Button>
          )}
        </div>
        <p role={status?.kind === "error" ? "alert" : "status"} className={`min-h-5 text-[15px] ${status?.kind === "error" ? "text-red-700" : "text-green-800"}`}>
          {status?.text ?? ""}
        </p>
      </form>

      <section className="mt-6" aria-labelledby="journal-notes-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="journal-notes-heading" className="font-[family-name:var(--font-display)] text-xl font-semibold text-themed-text">Your notes</h2>
          {entries.length > 0 && (
            <a href="/api/v1/journal/export" download className="text-[15px] font-semibold text-brand hover:underline">
              Download my notes
            </a>
          )}
        </div>
        {loadState === "loading" && <p className="mt-3 text-gray-600">Loading...</p>}
        {loadState === "failed" && (
          <p className="mt-3 text-gray-700">
            Your notes could not be loaded.{" "}
            <button type="button" className="font-semibold text-brand hover:underline" onClick={() => void load()}>
              Try again
            </button>
          </p>
        )}
        {loadState === "ready" && entries.length === 0 && (
          <p className="mt-3 text-gray-600">No notes yet.</p>
        )}
        <ul className="mt-3 space-y-3">
          {entries.map((entry) => (
            <li key={entry.id} className="rounded-2xl border border-gray-200 bg-white p-4">
              {entry.prompt_key !== null && JOURNAL_PROMPTS[entry.prompt_key] && (
                <p className="text-sm font-semibold text-gray-600">{JOURNAL_PROMPTS[entry.prompt_key]}</p>
              )}
              <p className="mt-1 whitespace-pre-wrap break-words text-[15px] text-gray-900">{entry.body}</p>
              <p className="mt-2 text-sm text-gray-500">Last edited {when(entry.updated_at)}</p>
              <div className="mt-2 flex flex-wrap gap-4">
                <button
                  type="button"
                  className="min-h-11 font-semibold text-brand hover:underline"
                  onClick={() => {
                    setDraft({ id: entry.id, version: entry.version, text: entry.body, prompt: entry.prompt_key });
                    setStatus(null);
                    document.getElementById(textId)?.focus();
                  }}
                >
                  Edit
                </button>
                {confirmDelete === entry.id ? (
                  <>
                    <button type="button" className="min-h-11 font-semibold text-red-700 hover:underline" onClick={() => void remove(entry.id)}>
                      Yes, delete this note
                    </button>
                    <button type="button" className="min-h-11 text-gray-700 hover:underline" onClick={() => setConfirmDelete(null)}>
                      Keep it
                    </button>
                  </>
                ) : (
                  <button type="button" className="min-h-11 text-gray-700 hover:underline" onClick={() => setConfirmDelete(entry.id)}>
                    Delete
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
