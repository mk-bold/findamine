import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it, vi } from "vitest";
import { canUseGroups, GROUP_ROLES_ALLOWED } from "@/lib/groups/eligibility";
import { groupError } from "@/lib/groups/errors";
import { GROUP_MAX_MEMBERS } from "@/lib/groups/membership";
import { GROUP_NAME_MAX, parseGroupName } from "@/lib/groups/request";

const SQL = readFileSync(join(process.cwd(), "supabase/migrations/105_groups.sql"), "utf8");
const NOW = Date.parse("2026-12-31T12:00:00Z");

describe("who may use groups", () => {
  it("allows every adult role", () => {
    for (const role of ["adult", "parent", "teacher", "hunt_creator", "admin", "researcher"]) {
      expect(canUseGroups({ role }, NOW)).toBe(true);
    }
  });

  it("refuses children, teens, and any role nobody has listed", () => {
    for (const role of ["child", "teen", "game_master", "something_new", "", null, undefined]) {
      expect(canUseGroups({ role }, NOW)).toBe(false);
    }
  });

  it("refuses an adult role whose birth date or age band says under 18", () => {
    expect(canUseGroups({ role: "adult", date_of_birth: "2010-01-01" }, NOW)).toBe(false);
    expect(canUseGroups({ role: "adult", date_of_birth: "not a date" }, NOW)).toBe(false);
    expect(canUseGroups({ role: "parent", effective_band: "teen" }, NOW)).toBe(false);
    expect(canUseGroups({ role: "adult", date_of_birth: "1990-01-01", effective_band: "adult" }, NOW)).toBe(true);
  });
});

describe("the database and the app agree", () => {
  it("on roles, the member limit and the name length", () => {
    const roles = /u\.role in \(([^)]*)\)/.exec(SQL)?.[1].split(",").map((r) => r.trim().replaceAll("'", ""));
    expect(roles).toEqual([...GROUP_ROLES_ALLOWED]);
    expect(SQL).toContain(`c_max_members constant integer := ${GROUP_MAX_MEMBERS};`);
    expect(SQL).toContain(`char_length(name) between 1 and ${GROUP_NAME_MAX}`);
  });

  it("on every error a group function can raise", () => {
    // These two mean a bug, not something a person did.
    const internal = new Set(["group_history_is_closed", "group_needs_owner"]);
    const raised = [...new Set([...SQL.matchAll(/raise exception '(\w+)'/g)].map((m) => m[1]))];
    expect(raised.length).toBeGreaterThan(10);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const message of raised) {
      const status = groupError("test", { code: "P0001", message }).statusCode;
      expect([message, status === 500]).toEqual([message, internal.has(message)]);
    }
    spy.mockRestore();
  });
});

describe("groupError", () => {
  it("hides unexpected database messages and reports a missing migration", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const unknown = groupError("test", { code: "XX000", message: "relation secret_table broke" });
    expect(unknown.statusCode).toBe(500);
    expect(unknown.message).not.toContain("secret_table");
    expect(groupError("test", { code: "PGRST202", message: "no function" }).statusCode).toBe(503);
    expect(groupError("test", { code: "PGRST205", message: "no table" }).statusCode).toBe(503);
    expect(groupError("test", { message: "constructor" }).statusCode).toBe(500);
    spy.mockRestore();
  });
});

describe("parseGroupName", () => {
  it("trims and collapses spaces, and counts characters rather than UTF-16 units", () => {
    expect(parseGroupName("  Trail   Crew ", "adult")).toBe("Trail Crew");
    expect(parseGroupName("🌿".repeat(GROUP_NAME_MAX), "adult")).toHaveLength(GROUP_NAME_MAX * 2);
  });

  it("refuses empty, long, non-text and filtered names", () => {
    for (const bad of ["", "   ", 7, null, undefined, "x".repeat(GROUP_NAME_MAX + 1)]) {
      expect(() => parseGroupName(bad, "adult")).toThrow(expect.objectContaining({ statusCode: 400 }));
    }
    expect(() => parseGroupName("fuck this", "adult")).toThrow(expect.objectContaining({ statusCode: 422 }));
  });
});
