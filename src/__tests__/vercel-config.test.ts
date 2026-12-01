import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";

interface VercelConfig {
  crons?: { path: string; schedule: string }[];
  schedules?: Record<string, { path: string; schedule: string }>;
  redirects?: { source: string; destination: string; permanent?: boolean; has?: { type: string; value: string }[] }[];
}

const config = JSON.parse(readFileSync("vercel.json", "utf8")) as VercelConfig;

describe("vercel.json jobs", () => {
  it("runs each job path from one place only (crons or schedules, never both)", () => {
    const paths = [
      ...(config.crons ?? []).map((c) => c.path),
      ...Object.values(config.schedules ?? {}).map((s) => s.path),
    ];
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("keeps hunt-releases on the 15-minute schedule (stop release times need it)", () => {
    expect(config.schedules?.["hunt-releases"]).toMatchObject({ path: "/api/cron/hunt-releases", schedule: "*/15 * * * *" });
  });
});
