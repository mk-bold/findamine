import { execFileSync } from "node:child_process";
import { describe, it, expect } from "vitest";
import { isTestAccount } from "@/lib/research/study-config";
import { xpWeekAt } from "@/lib/social/weekly-xp";

/**
 * get_weekly_xp() (migration 106) against a real Postgres. The in-memory
 * Supabase double can't run SQL, so this file is skipped unless
 * WEEKLY_XP_TEST_DB_URL names a LOCAL database with the migrations applied and
 * psql is on the PATH:
 *
 *   WEEKLY_XP_TEST_DB_URL=postgres://postgres@127.0.0.1:5432/findamine_test npx vitest run weekly-xp-sql
 *
 * Every test runs in one transaction that is rolled back.
 */

const DB_URL = process.env.WEEKLY_XP_TEST_DB_URL ?? "";
if (DB_URL) {
  const url = new URL(DB_URL);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.search) {
    throw new Error("WEEKLY_XP_TEST_DB_URL must be a plain URL for a database on this machine.");
  }
}

const WEEK = xpWeekAt(new Date("2026-10-28T18:00:00Z")); // 2026-10-26 to 2026-11-02, clocks go back
const LAST_WEEK = "2026-10-20T18:00:00Z";
const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const [ANN, BEN, CAT, CREATOR] = [uuid(1), uuid(2), uuid(3), uuid(4)];
const [HUNT, HIDDEN] = [uuid(101), uuid(102)];
const [STOP, STOP_2] = [uuid(201), uuid(202)];
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const FIXTURE = `
  insert into public.users (id, email, role, metadata) values
    ('${ANN}', 'ann@example.com', 'adult', '{}'),
    ('${BEN}', 'ben@example.com', 'adult', '{}'),
    ('${CAT}', 'cat@example.com', 'adult', null),
    ('${CREATOR}', 'creator@example.com', 'hunt_creator', '{}');
  insert into public.hunts (id, title, created_by, metadata) values
    ('${HUNT}', 'Open', '${CREATOR}', '{}'),
    ('${HIDDEN}', 'Quiet', '${CREATOR}', '{"hide_scores": true}');`;

interface Entry {
  user?: string;
  amount?: number;
  source?: string;
  stop?: string | null;
  hunt?: string | null;
  at?: string;
}

function ledger(...entries: Entry[]): string {
  const values = entries.map((e) => {
    const { user = ANN, amount = 100, source = "challenge", stop = STOP, hunt = HUNT, at = "2026-10-28T18:00:00Z" } = e;
    return `('${user}', ${amount}, '${source}', ${stop ? `'${stop}'` : "null"}, ${hunt ? `'${hunt}'` : "null"}, '${at}')`;
  });
  return `insert into public.points_ledger (user_id, amount, source_type, source_id, hunt_id, created_at) values ${values.join(",")};`;
}

/** Runs the setup and one query in a rolled-back transaction; returns the query's rows. */
function query<T>(setup: string, select: string): T[] {
  const sql = `begin; ${FIXTURE} ${setup}
    select coalesce(json_agg(t), '[]') from (${select}) t; rollback;`;
  const out = execFileSync("psql", ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-d", DB_URL], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out) as T[];
}

const call = (users: readonly string[] | null, week = WEEK, extra = "") =>
  `select user_id, xp from public.get_weekly_xp('${week.startsAt}', '${week.endsAt}', ${
    users ? `array[${users.map((u) => `'${u}'`).join(",")}]::uuid[]` : "null"
  }${extra}) with ordinality as r(user_id, xp, n) order by n`;

const totals = (setup: string, users: readonly string[] | null = [ANN, BEN, CAT], week = WEEK) =>
  Object.fromEntries(query<{ user_id: string; xp: number }>(setup, call(users, week)).map((r) => [r.user_id, r.xp]));

describe.skipIf(!DB_URL)("get_weekly_xp()", () => {
  it("adds up a week's first completions per player", () => {
    const setup = ledger({ amount: 80 }, { amount: 65, stop: STOP_2 }, { user: BEN, amount: 90 });
    expect(totals(setup)).toEqual({ [ANN]: 145, [BEN]: 90 });
  });

  it("pays 100%, then 25%, then nothing for the same stop", () => {
    const setup = ledger(
      { amount: 60, at: "2026-10-27T18:00:00Z" },
      { amount: 100, at: "2026-10-28T18:00:00Z" },
      { amount: 100, at: "2026-10-29T18:00:00Z" },
      { amount: 100, at: "2026-10-30T18:00:00Z" }
    );
    expect(totals(setup)).toEqual({ [ANN]: 85 });
  });

  it("counts completions from earlier weeks toward the replay rule", () => {
    expect(totals(ledger({ at: LAST_WEEK }, {}))).toEqual({ [ANN]: 25 });
    expect(totals(ledger({ at: "2026-01-05T18:00:00Z" }, { at: LAST_WEEK }, {}))).toEqual({});
  });

  it("does not let a later replay change the week before it", () => {
    const before = xpWeekAt(new Date(LAST_WEEK));
    expect(totals(ledger({ at: LAST_WEEK }, {}), [ANN], before)).toEqual({ [ANN]: 100 });
  });

  it("counts each player's and each stop's replays separately", () => {
    const setup = ledger({ at: LAST_WEEK }, { stop: STOP_2 }, { user: BEN });
    expect(totals(setup)).toEqual({ [ANN]: 100, [BEN]: 100 });
  });

  it("cannot be won by repeating one hunt", () => {
    const replays = Array.from({ length: 50 }, (_, i): Entry => ({ at: `2026-10-28T18:${String(i).padStart(2, "0")}:00Z` }));
    const setup = ledger(...replays, { user: BEN, amount: 70 }, { user: BEN, amount: 70, stop: STOP_2 });
    expect(totals(setup)).toEqual({ [BEN]: 140, [ANN]: 125 });
  });

  it("gives simultaneous completions a stable order", () => {
    // Same instant: the lower ledger id is the first completion.
    const row = (id: number, amount: number) =>
      `insert into public.points_ledger (id, user_id, amount, source_type, source_id, hunt_id, created_at)
       values ('${uuid(id)}', '${ANN}', ${amount}, 'challenge', '${STOP}', '${HUNT}', '2026-10-28T18:00:00Z');`;
    expect(totals(row(302, 40) + row(301, 80))).toEqual({ [ANN]: 90 });
    expect(totals(row(301, 80) + row(302, 40))).toEqual({ [ANN]: 90 });
  });

  it("includes the week's first instant and excludes its last, across the clock change", () => {
    const setup = ledger(
      { amount: 1, stop: uuid(211), at: "2026-10-26T05:59:59.999Z" }, // Sunday night before
      { amount: 2, stop: uuid(212), at: WEEK.startsAt },
      { amount: 4, stop: uuid(213), at: "2026-11-02T06:59:59.999Z" }, // Sunday 23:59 MST
      { amount: 8, stop: uuid(214), at: WEEK.endsAt }
    );
    expect(totals(setup)).toEqual({ [ANN]: 6 });
  });

  it("ignores every source that isn't finishing a stop", () => {
    const sources = ["hunt_complete", "badge", "streak", "kudos", "mentor", "bonus", "seasonal", "adjustment", "referral"];
    const setup = ledger({ amount: 10 }, ...sources.map((source): Entry => ({ source })));
    expect(totals(setup)).toEqual({ [ANN]: 10 });
  });

  it("ignores referral rewards, including the welcome bonus, which is written as 'bonus'", () => {
    const setup = ledger(
      { amount: 10 },
      { amount: 50, source: "bonus", stop: null, hunt: null }, // as services/referral.ts writes the welcome bonus
      { amount: 50, source: "bonus", stop: STOP_2 }, // left out for its source, not for its missing stop
      { amount: 20, source: "referral", stop: STOP_2 }
    );
    expect(totals(setup)).toEqual({ [ANN]: 10 });
  });

  it("ignores rows that don't say which stop or hunt they are for", () => {
    expect(totals(ledger({ stop: null }, { hunt: null, stop: STOP_2 }))).toEqual({});
  });

  it("leaves out hunts that hide scores", () => {
    expect(totals(ledger({ hunt: HIDDEN, stop: STOP_2 }, { amount: 30 }))).toEqual({ [ANN]: 30 });
    const shown = `update public.hunts set metadata = '{"hide_scores": false}' where id = '${HUNT}';`;
    expect(totals(shown + ledger({}))).toEqual({ [ANN]: 100 });
  });

  it("gives creators nothing for their own hunts, and full XP for anyone else's", () => {
    const other = `insert into public.hunts (id, title, created_by, metadata) values ('${uuid(103)}', 'Other', '${ANN}', '{}');`;
    const setup = other + ledger({ user: CREATOR }, { user: CREATOR, stop: STOP_2, hunt: uuid(103), amount: 40 }, {});
    expect(totals(setup, [ANN, CREATOR])).toEqual({ [ANN]: 100, [CREATOR]: 40 });
  });

  it("leaves out test accounts and deleted accounts", () => {
    const setup = `
      update public.users set metadata = '{"demo_account": true}' where id = '${ANN}';
      update public.users set email = 'lt-1@loadtest.invalid' where id = '${BEN}';
      update public.users set deleted_at = now() where id = '${CAT}';
      ${ledger({}, { user: BEN }, { user: CAT })}`;
    expect(totals(setup)).toEqual({});
    const everyone = totals(setup, null);
    for (const user of [ANN, BEN, CAT]) expect(everyone).not.toHaveProperty(user);
  });

  it("agrees with isTestAccount() on what a test account is", () => {
    const cases = [
      { email: "demo@findamine.invalid", metadata: null },
      { email: " LT-001@LOADTEST.INVALID ", metadata: {} },
      { email: "a@example.com", metadata: { demo_account: true } },
      { email: "a@example.com", metadata: { research_excluded: true } },
      { email: "a@example.com", metadata: { demo_account: "true", research_excluded: 1 } },
      { email: "a@example.com", metadata: { demo_account: false } },
      { email: "a@invalid.com", metadata: {} },
      { email: "a@example.com", metadata: null },
      { email: null, metadata: null },
    ];
    const rows = cases.map(
      (c, i) => `(${i}, ${c.email === null ? "null" : quote(c.email)}, ${c.metadata ? quote(JSON.stringify(c.metadata)) : "null"})`
    );
    const found = query<{ hit: boolean }>(
      "",
      `select public.is_test_account(e, m::jsonb) as hit from (values ${rows.join(",")}) v(i, e, m) order by i`
    );
    expect(found.map((r) => r.hit)).toEqual(cases.map((c) => isTestAccount(c)));
  });

  it("limits to the players asked for; null is everyone and an empty list is nobody", () => {
    const setup = ledger({}, { user: BEN, amount: 50 });
    expect(totals(setup, [BEN, BEN])).toEqual({ [BEN]: 50 });
    expect(totals(setup, [])).toEqual({});
    expect(totals(setup, null)).toMatchObject({ [ANN]: 100, [BEN]: 50 });
  });

  it("orders best first, then by id, and pages without gaps", () => {
    const setup = ledger({ user: CAT, amount: 50 }, { user: BEN, amount: 50 }, { amount: 70 });
    const ids = (extra: string) =>
      query<{ user_id: string }>(setup, call([ANN, BEN, CAT], WEEK, extra)).map((r) => r.user_id);
    expect(ids("")).toEqual([ANN, BEN, CAT]);
    expect(ids(", 2, 0")).toEqual([ANN, BEN]);
    expect(ids(", 2, 2")).toEqual([CAT]);
  });

  it("rounds a player's total once, not each replay", () => {
    // 25% of 1 is 0.25: four of them make 1 point.
    const pairs = [221, 222, 223, 224].flatMap((n): Entry[] => [
      { amount: 1, stop: uuid(n), at: LAST_WEEK },
      { amount: 1, stop: uuid(n) },
    ]);
    expect(totals(ledger(...pairs))).toEqual({ [ANN]: 1 });
  });

  it("holds past 1,000 ledger rows", () => {
    const setup = `
      insert into public.points_ledger (user_id, amount, source_type, source_id, hunt_id, created_at)
      select '${ANN}', 2, 'challenge', gen_random_uuid(), '${HUNT}', '2026-10-27T12:00:00Z'::timestamptz + n * interval '1 second'
      from generate_series(1, 2500) n;`;
    expect(totals(setup)).toEqual({ [ANN]: 5000 });
  });

  it("can be called by the service role only", () => {
    const rows = query<{ role: string; allowed: boolean }>(
      "",
      `select r as role, bool_or(has_function_privilege(r, f, 'execute')) as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) r,
            unnest(array[
              'public.get_weekly_xp(timestamptz, timestamptz, uuid[], int, int)',
              'public.weekly_xp_replay_percent(bigint)',
              'public.is_test_account(text, jsonb)']) f
       group by r order by r`
    );
    expect(rows).toEqual([
      { role: "anon", allowed: false },
      { role: "authenticated", allowed: false },
      { role: "service_role", allowed: true },
    ]);
  });
});
