import { describe, it, expect } from "vitest";
import { pickPromptWave } from "@/lib/research/survey-prompt";
import type { QualtricsWave } from "@/lib/research/qualtrics";

const w = (wave: QualtricsWave, status: string, url: string | null = "https://example.test/s") => ({ wave, status, url });
const none = new Set<string>();

describe("which survey the play screen offers after a find", () => {
  it("offers Survey 2 once it is open", () => {
    expect(pickPromptWave([w("T1", "open"), w("MID", "open"), w("T2", "not_yet")], none, null, 3)?.wave).toBe("MID");
  });

  it("offers nothing before the 3rd find opens Survey 2, and never T0 or T1", () => {
    expect(pickPromptWave([w("T0", "open"), w("T1", "open"), w("MID", "not_yet")], none, null, 2)).toBeNull();
  });

  it("offers Survey 3 after Survey 2 is done or opened here", () => {
    const waves = [w("MID", "done"), w("T2", "open")];
    expect(pickPromptWave(waves, none, null, 6)?.wave).toBe("T2");
    expect(pickPromptWave([w("MID", "open"), w("T2", "open")], new Set(["MID"]), null, 6)?.wave).toBe("T2");
  });

  it("offers Survey 2 first when both are open", () => {
    expect(pickPromptWave([w("T2", "open"), w("MID", "open")], none, null, 6)?.wave).toBe("MID");
  });

  it("stays away after Later until the next find, then comes back", () => {
    const waves = [w("MID", "open")];
    expect(pickPromptWave(waves, none, 3, 3)).toBeNull();
    expect(pickPromptWave(waves, none, 3, 4)?.wave).toBe("MID");
  });

  it("skips a survey with no link or one already opened on this device", () => {
    expect(pickPromptWave([w("MID", "open", null)], none, null, 3)).toBeNull();
    expect(pickPromptWave([w("MID", "open")], new Set(["MID"]), null, 3)).toBeNull();
  });
});
