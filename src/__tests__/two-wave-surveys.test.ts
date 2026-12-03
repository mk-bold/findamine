import { describe, it, expect } from "vitest";
import {
  buildSurveyUrl,
  isQualtricsWave,
  participantVisibleWaves,
  surveyPlanFor,
  surveyWaves,
  twoWaveConfig,
  waveOpensAt,
  END_FALLBACK_DAY,
  FOUR_WAVE_PLAN,
  MIDWEEK_FALLBACK_DAY,
  START_FALLBACK_HOURS,
  TWO_WAVE_PLAN,
  WAVE_DEFINITIONS,
  type ParticipantSurveyState,
  type TwoWaveConfig,
} from "@/lib/research/qualtrics";
import { QUALTRICS_COLUMN_HEADERS } from "@/lib/services/pilot-export";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FROM = "2026-11-30T00:00:00-07:00";
const ENROLLED = "2026-11-30T17:00:00.000Z"; // Monday 10:00 Mountain Time
const PILOT_ENROLLED = "2026-11-18T17:00:00.000Z";
const MIDWEEK_OPENS = "2026-12-04T08:00:00-07:00";
const END_OPENS = "2026-12-08T08:00:00-07:00";
const after = (iso: string, ms: number) => new Date(Date.parse(iso) + ms);

const ENV = {
  QUALTRICS_TWO_WAVE_FROM: FROM,
  QUALTRICS_START_SURVEY_ID: "SV_startSURVEY0001",
  QUALTRICS_MIDWEEK_SURVEY_ID: "SV_midweekSURVEY03",
  QUALTRICS_MIDWEEK_OPENS_AT: MIDWEEK_OPENS,
  QUALTRICS_END_SURVEY_ID: "SV_endSURVEY00002",
  QUALTRICS_END_OPENS_AT: END_OPENS,
};
const CONFIG = twoWaveConfig(ENV) as TwoWaveConfig;

function state(over: Partial<ParticipantSurveyState> = {}): ParticipantSurveyState {
  return {
    participantCode: "FM-ABC234",
    enrolledAt: ENROLLED,
    midSurvey: true,
    peouBlock: true,
    firstPrivacyViewAt: null,
    markedDone: new Set(),
    ...over,
  };
}

describe("two-wave survey config", () => {
  it("is off unless a start instant is set, and reads the rest when it is", () => {
    expect(twoWaveConfig({})).toBeNull();
    expect(twoWaveConfig({ QUALTRICS_TWO_WAVE_FROM: "soon" })).toBeNull();
    expect(twoWaveConfig({ QUALTRICS_START_SURVEY_ID: "SV_startSURVEY0001" })).toBeNull();
    expect(CONFIG).toEqual({
      fromMs: Date.parse(FROM),
      startSurveyId: "SV_startSURVEY0001",
      midweekSurveyId: "SV_midweekSURVEY03",
      endSurveyId: "SV_endSURVEY00002",
      midweekOpensAtMs: Date.parse(MIDWEEK_OPENS),
      endOpensAtMs: Date.parse(END_OPENS),
    });
  });

  it("drops a survey ID that could not be a Qualtrics survey", () => {
    const config = twoWaveConfig({
      QUALTRICS_TWO_WAVE_FROM: FROM,
      QUALTRICS_START_SURVEY_ID: "https://evil.example/?x=",
      QUALTRICS_MIDWEEK_SURVEY_ID: "SV_bad/../x",
      QUALTRICS_MIDWEEK_OPENS_AT: "2026-12-04T08:00:00",
      QUALTRICS_END_SURVEY_ID: " SV_endSURVEY00002 ",
      QUALTRICS_END_OPENS_AT: "next week",
    });
    expect(config).toMatchObject({
      startSurveyId: null,
      midweekSurveyId: null,
      // No offset: refused rather than read as UTC.
      midweekOpensAtMs: null,
      endSurveyId: "SV_endSURVEY00002",
      endOpensAtMs: null,
    });
  });

  it("trims pasted quotes and whitespace from the mid-week settings", () => {
    const config = twoWaveConfig({
      QUALTRICS_TWO_WAVE_FROM: FROM,
      QUALTRICS_MIDWEEK_SURVEY_ID: ' "SV_midweekSURVEY03"\n',
      QUALTRICS_MIDWEEK_OPENS_AT: ` '${MIDWEEK_OPENS}' `,
    });
    expect(config).toMatchObject({ midweekSurveyId: "SV_midweekSURVEY03", midweekOpensAtMs: Date.parse(MIDWEEK_OPENS) });
  });
});

describe("which plan a participant is on", () => {
  it("keeps everyone on four waves while the two-wave plan is off", () => {
    expect(surveyPlanFor(ENROLLED, null)).toBe(FOUR_WAVE_PLAN);
    expect(surveyWaves(state(), after(ENROLLED, DAY), 28, null).map((w) => w.wave)).toEqual(["T0", "T1", "MID", "T2"]);
  });

  it("puts enrollments from the start instant on two waves and leaves the pilot alone", () => {
    expect(surveyPlanFor(FROM, CONFIG)).toBe(TWO_WAVE_PLAN);
    expect(surveyPlanFor(ENROLLED, CONFIG)).toBe(TWO_WAVE_PLAN);
    expect(surveyPlanFor(PILOT_ENROLLED, CONFIG)).toBe(FOUR_WAVE_PLAN);
    expect(surveyPlanFor("not a date", CONFIG)).toBe(FOUR_WAVE_PLAN);

    const finds = [1, 2, 3].map((d) => after(PILOT_ENROLLED, d * DAY).toISOString());
    const pilot = surveyWaves(
      state({ enrolledAt: PILOT_ENROLLED, findCompletedAts: finds }),
      after(PILOT_ENROLLED, 15 * DAY),
      28,
      CONFIG
    );
    expect(pilot.map((w) => w.wave)).toEqual(["T0", "T1", "MID", "T2"]);
    expect(pilot.find((w) => w.wave === "MID")?.status).toBe("open");
  });

  it("never gives a wave from the other plan an opening time", () => {
    const pilot = { enrolledAt: PILOT_ENROLLED, midSurvey: true, firstPrivacyViewAt: PILOT_ENROLLED };
    const cohort = { enrolledAt: ENROLLED, midSurvey: true, firstPrivacyViewAt: ENROLLED };
    for (const wave of TWO_WAVE_PLAN) expect(waveOpensAt(wave, pilot, 28, CONFIG)).toBeNull();
    for (const wave of FOUR_WAVE_PLAN) expect(waveOpensAt(wave, cohort, 28, CONFIG)).toBeNull();
  });
});

describe("two-wave schedule", () => {
  it("opens START at the first look at the privacy settings, or a day after enrolling", () => {
    const viewed = after(ENROLLED, 10 * 60_000).toISOString();
    const base = { enrolledAt: ENROLLED, midSurvey: null };
    expect(waveOpensAt("START", { ...base, firstPrivacyViewAt: viewed }, 28, CONFIG)).toBe(viewed);
    expect(waveOpensAt("START", { ...base, firstPrivacyViewAt: null }, 28, CONFIG)).toBe(
      after(ENROLLED, START_FALLBACK_HOURS * HOUR).toISOString()
    );
    // A first look three days in does not hold START back past the fallback.
    expect(waveOpensAt("START", { ...base, firstPrivacyViewAt: after(ENROLLED, 3 * DAY).toISOString() }, 28, CONFIG)).toBe(
      after(ENROLLED, START_FALLBACK_HOURS * HOUR).toISOString()
    );
  });

  it("opens MIDWEEK at the cohort's instant, never within a day of enrolling", () => {
    const base = { enrolledAt: ENROLLED, midSurvey: null, firstPrivacyViewAt: null };
    expect(waveOpensAt("MIDWEEK", base, 28, CONFIG)).toBe(new Date(MIDWEEK_OPENS).toISOString());

    const late = after(MIDWEEK_OPENS, -2 * HOUR).toISOString();
    expect(waveOpensAt("MIDWEEK", { ...base, enrolledAt: late }, 28, CONFIG)).toBe(after(late, DAY).toISOString());

    const noDate = { ...CONFIG, midweekOpensAtMs: null };
    expect(waveOpensAt("MIDWEEK", base, 28, noDate)).toBe(after(ENROLLED, MIDWEEK_FALLBACK_DAY * DAY).toISOString());
    // The pilot's MID is untouched: it still needs mid_survey and opens on day 14.
    expect(waveOpensAt("MIDWEEK", { ...base, enrolledAt: PILOT_ENROLLED }, 28, CONFIG)).toBeNull();
  });

  it("opens END at the cohort's instant, never within a day of enrolling", () => {
    const base = { enrolledAt: ENROLLED, midSurvey: null, firstPrivacyViewAt: null };
    expect(waveOpensAt("END", base, 28, CONFIG)).toBe(new Date(END_OPENS).toISOString());

    const late = after(END_OPENS, -2 * HOUR).toISOString();
    expect(waveOpensAt("END", { ...base, enrolledAt: late }, 28, CONFIG)).toBe(after(late, DAY).toISOString());

    const noDate = { ...CONFIG, endOpensAtMs: null };
    expect(waveOpensAt("END", base, 28, noDate)).toBe(after(ENROLLED, END_FALLBACK_DAY * DAY).toISOString());
  });

  it("walks a participant through not-yet, open and done", () => {
    const viewed = after(ENROLLED, 5 * 60_000).toISOString();
    const beforeTour = surveyWaves(state(), after(ENROLLED, 60_000), 28, CONFIG);
    expect(beforeTour.map((w) => [w.wave, w.status])).toEqual([
      ["START", "not_yet"],
      ["MIDWEEK", "not_yet"],
      ["END", "not_yet"],
    ]);

    const afterTour = surveyWaves(state({ firstPrivacyViewAt: viewed }), after(ENROLLED, 6 * 60_000), 28, CONFIG);
    const start = afterTour[0];
    expect(start.status).toBe("open");
    const url = new URL(start.url ?? "missing:");
    expect(url.pathname).toBe("/jfe/form/SV_startSURVEY0001");
    expect(url.searchParams.get("sid")).toBe("FM-ABC234");
    // The PEOU half-split belongs to the pilot's T2 only.
    expect(url.searchParams.has("peou")).toBe(false);
    expect(afterTour[1].status).toBe("not_yet");
    expect(afterTour[2].status).toBe("not_yet");

    const midweek = surveyWaves(
      state({ firstPrivacyViewAt: viewed, markedDone: new Set(["START"]) }),
      after(MIDWEEK_OPENS, HOUR),
      28,
      CONFIG
    );
    expect(midweek.map((w) => [w.wave, w.status])).toEqual([
      ["START", "done"],
      ["MIDWEEK", "open"],
      ["END", "not_yet"],
    ]);
    const midUrl = new URL(midweek[1].url ?? "missing:");
    expect(midUrl.pathname).toBe("/jfe/form/SV_midweekSURVEY03");
    expect(midUrl.searchParams.get("sid")).toBe("FM-ABC234");
    expect(midUrl.searchParams.has("peou")).toBe(false);

    const lastClass = surveyWaves(
      state({ firstPrivacyViewAt: viewed, markedDone: new Set(["START"]) }),
      after(END_OPENS, HOUR),
      28,
      CONFIG
    );
    // MIDWEEK stays open alongside END for anyone who has not finished it.
    expect(lastClass.map((w) => [w.wave, w.status])).toEqual([
      ["START", "done"],
      ["MIDWEEK", "open"],
      ["END", "open"],
    ]);
    expect(lastClass[2].url).toContain("/jfe/form/SV_endSURVEY00002?");
    expect(new URL(lastClass[2].url ?? "missing:").searchParams.has("peou")).toBe(false);
  });

  it("keeps a wave closed, with no link, while its survey ID is not set", () => {
    const config = { ...CONFIG, startSurveyId: null };
    expect(buildSurveyUrl("START", "FM-ABC234", {}, config)).toBeNull();
    const waves = surveyWaves(state({ firstPrivacyViewAt: ENROLLED }), after(ENROLLED, DAY), 28, config);
    expect(waves[0]).toMatchObject({ wave: "START", status: "not_yet", url: null });
    expect(waves[0].opensAt).toBe(ENROLLED);
  });

  it("keeps MIDWEEK closed, with no link, while its survey ID is not set", () => {
    const config = { ...CONFIG, midweekSurveyId: null };
    expect(buildSurveyUrl("MIDWEEK", "FM-ABC234", {}, config)).toBeNull();
    const waves = surveyWaves(state(), after(MIDWEEK_OPENS, HOUR), 28, config);
    expect(waves[1]).toMatchObject({ wave: "MIDWEEK", status: "not_yet", url: null });
    expect(waves[1].opensAt).toBe(new Date(MIDWEEK_OPENS).toISOString());
  });
});

describe("participant-facing wave list", () => {
  it("shows every wave when all two-week surveys are configured", () => {
    const waves = surveyWaves(state(), after(ENROLLED, HOUR), 28, CONFIG);
    expect(participantVisibleWaves(waves, CONFIG)).toEqual(waves);
  });

  it("hides a wave whose survey ID is not set instead of showing a date it will never open on", () => {
    const config = { ...CONFIG, endSurveyId: null };
    const waves = surveyWaves(state(), after(ENROLLED, HOUR), 28, config);
    expect(waves.map((w) => w.wave)).toEqual(["START", "MIDWEEK", "END"]);
    expect(waves[2]).toMatchObject({ status: "not_yet" });
    expect(waves[2].opensAt).not.toBeNull();
    expect(participantVisibleWaves(waves, config).map((w) => w.wave)).toEqual(["START", "MIDWEEK"]);
  });

  it("hides every two-week wave while no IDs are set, but keeps a finished one", () => {
    const config = { ...CONFIG, startSurveyId: null, midweekSurveyId: null, endSurveyId: null };
    const none = surveyWaves(state(), after(ENROLLED, 2 * DAY), 28, config);
    expect(participantVisibleWaves(none, config)).toEqual([]);
    const finished = surveyWaves(state({ markedDone: new Set(["START"]) }), after(ENROLLED, 2 * DAY), 28, config);
    expect(participantVisibleWaves(finished, config).map((w) => [w.wave, w.status])).toEqual([["START", "done"]]);
  });

  it("leaves a configured open wave and its link untouched", () => {
    const config = { ...CONFIG, midweekSurveyId: null };
    const waves = surveyWaves(state(), after(ENROLLED, 2 * DAY), 28, config);
    const visible = participantVisibleWaves(waves, config);
    expect(visible[0]).toEqual(waves[0]);
    expect(visible[0]).toMatchObject({ wave: "START", status: "open" });
    expect(visible[0].url).toContain("/jfe/form/SV_startSURVEY0001?");
  });

  it("leaves the pilot (four-wave) list unchanged, whatever the two-week config", () => {
    for (const config of [null, CONFIG, { ...CONFIG, startSurveyId: null, midweekSurveyId: null, endSurveyId: null }]) {
      const pilot = surveyWaves(state({ enrolledAt: PILOT_ENROLLED }), after(PILOT_ENROLLED, 15 * DAY), 28, config);
      expect(pilot.map((w) => w.wave)).toEqual(["T0", "T1", "MID", "T2"]);
      expect(participantVisibleWaves(pilot, config)).toEqual(pilot);
    }
  });
});

describe("two-wave bookkeeping", () => {
  it("accepts the new wave names and gives them export columns", () => {
    expect(isQualtricsWave("START")).toBe(true);
    expect(isQualtricsWave("MIDWEEK")).toBe(true);
    expect(isQualtricsWave("END")).toBe(true);
    expect(isQualtricsWave("start")).toBe(false);
    expect(QUALTRICS_COLUMN_HEADERS).toEqual(
      expect.arrayContaining(["q_t0_opens_at", "q_start_opens_at", "q_start_marked_done_at", "q_end_first_launch_at", "q_midweek_opens_at", "q_midweek_first_launch_at", "q_midweek_marked_done_at"])
    );
  });

  it("titles the new surveys without naming what the study is about", () => {
    for (const wave of TWO_WAVE_PLAN) {
      expect(WAVE_DEFINITIONS[wave].title).not.toMatch(/privacy|expect/i);
    }
  });

  it("gives every two-week survey its own title (bell items are deduped on title)", () => {
    const titles = TWO_WAVE_PLAN.map((w) => WAVE_DEFINITIONS[w].title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(TWO_WAVE_PLAN).toEqual(["START", "MIDWEEK", "END"]);
  });
});
