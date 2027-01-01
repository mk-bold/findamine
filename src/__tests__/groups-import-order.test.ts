import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * eligibility.ts and errors.ts used to import each other. Loaded in that order,
 * as every group route does, errors.ts read a constant that did not exist yet
 * and the route answered 500. Vitest reads it as undefined instead of throwing.
 */
describe("group modules load in any order", () => {
  beforeEach(() => vi.resetModules());

  it.each(["eligibility", "request", "study-pause", "errors", "read"])("%s first", async (first) => {
    await import(`@/lib/groups/${first}.ts`);
    const { groupError } = await import("@/lib/groups/errors");
    expect(groupError("test", { message: "group_not_eligible" }).message).toBe("Groups are only available to adult accounts.");
  });
});
