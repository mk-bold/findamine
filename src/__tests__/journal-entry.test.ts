import { describe, expect, it } from "vitest";
import { JOURNAL_MAX_CHARACTERS, JOURNAL_PROMPTS, isJournalEnabled, mayKeepJournal, validateJournalEntry } from "@/lib/journal/entry";

describe("discovery journal input", () => {
  it("preserves the player's words, whitespace and line breaks", () => {
    const text = "  I noticed a feather.\nWhy is it blue?  ";
    expect(validateJournalEntry({ text })).toEqual({ ok: true, value: { text, prompt: null } });
  });

  it("rejects empty, malformed and database-incompatible text", () => {
    for (const input of [null, [], {}, { text: "  \n" }, { text: 1 }, { text: "a\0b" }, { text: "\uD800" }, { text: "\uDC00" }]) {
      expect(validateJournalEntry(input).ok).toBe(false);
    }
  });

  it("counts Unicode characters without silently shortening notes", () => {
    expect(validateJournalEntry({ text: "🌿".repeat(JOURNAL_MAX_CHARACTERS) }).ok).toBe(true);
    expect(validateJournalEntry({ text: "🌿".repeat(JOURNAL_MAX_CHARACTERS + 1) }).ok).toBe(false);
  });

  it("does not accept client-provided ownership or other extra fields", () => {
    expect(validateJournalEntry({ text: "hello", owner_id: "someone-else" }).ok).toBe(false);
    expect(validateJournalEntry({ text: "hello", version: 1 }).ok).toBe(false);
  });

  it("requires a valid version for updates to support conflict detection", () => {
    for (const version of [undefined, 0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
      expect(validateJournalEntry({ text: "hello", version }, true).ok).toBe(false);
    }
    expect(validateJournalEntry({ text: "hello", version: 2 }, true)).toEqual({
      ok: true, value: { text: "hello", prompt: null, version: 2 },
    });
  });

  it("provides optional static prompts without generating an answer", () => {
    expect(JOURNAL_PROMPTS).toHaveLength(3);
    expect(JOURNAL_PROMPTS.every((prompt) => prompt.endsWith("?"))).toBe(true);
  });
});

describe("journal release flag and eligibility", () => {
  it("is off unless the flag is exactly 1", () => {
    expect(isJournalEnabled({})).toBe(false);
    expect(isJournalEnabled({ FINDAMINE_JOURNAL_ENABLED: "true" })).toBe(false);
    expect(isJournalEnabled({ FINDAMINE_JOURNAL_ENABLED: "1" })).toBe(true);
  });

  it("excludes child accounts and fails closed on missing or unknown roles", () => {
    for (const role of ["child", null, undefined, "", "Child", "guest"]) expect(mayKeepJournal(role)).toBe(false);
    for (const role of ["teen", "adult", "parent", "teacher"]) expect(mayKeepJournal(role)).toBe(true);
  });

  it("accepts a listed reflection question and rejects anything else", () => {
    expect(validateJournalEntry({ text: "hi", prompt: 2 })).toEqual({ ok: true, value: { text: "hi", prompt: 2 } });
    for (const prompt of [3, -1, 1.5, "0"]) expect(validateJournalEntry({ text: "hi", prompt }).ok).toBe(false);
  });
});
