/**
 * Qualtrics surveys for the privacy study. Qualtrics is the study's survey
 * source of record; the app only tells participants when each survey is open
 * and hands them a link that carries their Study ID.
 *
 * Two survey plans, chosen by when a participant enrolled:
 *
 *   four-wave (pilot, 2026-11)  T0, T1, MID, T2. Survey IDs come from
 *     ~/Desktop/Findamine/qualtrics/surveys.json (built by qualtrics/build.mjs).
 *   two-wave (two-week study, from 2026-11-30)  START, MIDWEEK, END. On only
 *     when QUALTRICS_TWO_WAVE_FROM is set; survey IDs come from the environment
 *     (built by qualtrics/build-twoweek.mjs), so they can be set without a
 *     code change. See twoWaveConfig. The plan kept its "two-wave" name when
 *     the short MIDWEEK check-in was added (2026-11-29); MIDWEEK is its own
 *     name so it never mixes with the pilot's MID in the launch log or exports.
 *
 * The link fields match the builders' URL_FIELDS: sid, src, platform,
 * app_version, and peou (four-wave T2 only).
 *
 * Pure (no I/O), so the schedule rules are unit tested directly.
 */

export const QUALTRICS_HOST = "https://byu.az1.qualtrics.com";

export type QualtricsWave = "T0" | "T1" | "MID" | "T2" | "START" | "MIDWEEK" | "END";

export const FOUR_WAVE_PLAN: readonly QualtricsWave[] = ["T0", "T1", "MID", "T2"];
/** The two-week study's plan, in the order the surveys open. */
export const TWO_WAVE_PLAN: readonly QualtricsWave[] = ["START", "MIDWEEK", "END"];

/** Every wave of either plan (export columns, input validation). */
export const QUALTRICS_WAVES: readonly QualtricsWave[] = [...FOUR_WAVE_PLAN, ...TWO_WAVE_PLAN];

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Four-wave surveys open on finds, not days (Mark, 2026-12-02), for
 * participants who enrolled on or after FIND_GATED_FROM (Mark, 2026-12-03).
 * The consent promises Survey 2 (MID) after 3 clues and Survey 3 (T2, which
 * holds the debrief) after 6. A find counts once per distinct find completed
 * at or after enrolling. MID is for every one of these participants: the
 * mid_survey flag does not gate it. T2 also needs 2 of the 6 finds to be in
 * The Getaway, everyone's second hunt (lib/hunts/second-hunt), since most
 * hunts have fewer than 6 stops.
 */
export const MID_OPEN_FINDS = 3;
export const T2_OPEN_FINDS = 6;
export const T2_SECOND_HUNT_FINDS = 2;

/**
 * Midnight 2026-12-01 in America/Denver. Participants who enrolled before
 * this keep the schedule they had before the find rule (PR #9): MID on day
 * MID_OPEN_DAY for the mid_survey half only, T2 on the T2 day.
 */
export const FIND_GATED_FROM = "2026-12-01T00:00:00-07:00";
const FIND_GATED_FROM_MS = Date.parse(FIND_GATED_FROM);

/**
 * Grandfather rule for the Getaway condition on T2 (Mark, 2026-12-03): a
 * participant whose 6th find was completed before this instant keeps Survey 3
 * at the 6th find, with no Getaway finds needed. It stands for "before the
 * Getaway rule went live". The default is the end of 2026-12-03 in Denver,
 * the day the rule was approved. If the rule deploys later, set
 * QUALTRICS_T2_GETAWAY_FROM (an instant with an offset) to the deploy time so
 * nobody who reached 6 finds before then loses an open survey. The rule only
 * looks at when the 6th find happened, so the result never changes later.
 */
export const DEFAULT_T2_GETAWAY_FROM = "2026-12-04T00:00:00-07:00";

export function t2GetawayFromMs(env: Env = process.env): number {
  return instant(env.QUALTRICS_T2_GETAWAY_FROM) ?? Date.parse(DEFAULT_T2_GETAWAY_FROM);
}

/** Earlier enrollees: the week-2 check-in, for the mid_survey half only. */
export const MID_OPEN_DAY = 14;

/** True when Survey 2 and 3 open on finds for this participant (enrolled on or after FIND_GATED_FROM). */
export function findGatedSurveys(enrolledAt: string): boolean {
  const enrolled = Date.parse(enrolledAt);
  return Number.isFinite(enrolled) && enrolled >= FIND_GATED_FROM_MS;
}

const nth = (n: number) => ({ 1: "1st", 2: "2nd", 3: "3rd" } as Record<number, string>)[n] ?? `${n}th`;

/**
 * Study-page text for a survey that isn't open yet. For find-gated
 * participants Survey 2 and 3 open on finds, so the text names the find; T2
 * also shows its fallback date. Earlier enrollees see the date, as before.
 * Pure.
 */
export function notYetText(
  wave: { wave: QualtricsWave; opens_at: string | null },
  formatDate: (iso: string) => string,
  findGated: boolean = true
): string {
  if (findGated && wave.wave === "MID") return `Opens after your ${nth(MID_OPEN_FINDS)} find`;
  if (findGated && wave.wave === "T2") {
    const byFinds = `Opens after ${T2_OPEN_FINDS} finds, with ${T2_SECOND_HUNT_FINDS} of them in The Getaway`;
    return wave.opens_at ? `${byFinds}, or on ${formatDate(wave.opens_at)}` : byFinds;
  }
  return wave.opens_at ? `Opens ${formatDate(wave.opens_at)}` : "Opens later";
}

/**
 * The end-of-study survey's day: earlier enrollees get it this many days
 * after enrolling; for find-gated participants it is the fallback, so every
 * participant still reaches the debrief without 6 finds. Defaults to 28; set QUALTRICS_T2_DAY to change it without a code
 * edit.
 */
export const DEFAULT_T2_OPEN_DAY = 28;

type Env = Record<string, string | undefined>;

export function t2OpenDay(env: Env = process.env): number {
  const raw = Number(env.QUALTRICS_T2_DAY);
  return Number.isInteger(raw) && raw > 0 && raw <= 120 ? raw : DEFAULT_T2_OPEN_DAY;
}

// ── Two-wave plan ──────────────────────────────────────────────

/**
 * START asks what a participant expects of the settings they have just seen,
 * so it opens at their first look at the privacy page (the welcome tour
 * counts). Someone who never opens that page gets it this long after enrolling.
 */
export const START_FALLBACK_HOURS = 24;

/** MIDWEEK with no fixed opening time: this many days after enrolling. */
export const MIDWEEK_FALLBACK_DAY = 7;

/**
 * MIDWEEK never opens sooner than this after enrolling, even for a late
 * joiner, so it always comes after START (which opens within 24 hours).
 */
export const MIDWEEK_MIN_HOURS_AFTER_ENROLLING = 24;

/** END with no fixed opening time: this many days after enrolling. */
export const END_FALLBACK_DAY = 10;

/** END never opens sooner than this after enrolling, even for a late joiner. */
export const END_MIN_HOURS_AFTER_ENROLLING = 24;

export interface TwoWaveConfig {
  /** Enrollments at or after this instant (ms) are on the two-wave plan. */
  fromMs: number;
  startSurveyId: string | null;
  midweekSurveyId: string | null;
  endSurveyId: string | null;
  /** The instant (ms) MIDWEEK opens for the whole cohort; null = MIDWEEK_FALLBACK_DAY after enrolling. */
  midweekOpensAtMs: number | null;
  /** The instant (ms) END opens for the whole cohort; null = END_FALLBACK_DAY after enrolling. */
  endOpensAtMs: number | null;
}

const SURVEY_ID_RE = /^SV_[A-Za-z0-9]{8,24}$/;

/** Ends in Z or a ±hh:mm / ±hhmm offset. A value without one would be read as UTC on the server. */
const HAS_OFFSET_RE = /(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * An env instant in ms, or null. Tolerates the whitespace and quotes that
 * pasting into a dashboard or piping into `vercel env add` leaves behind, and
 * refuses a value with no offset rather than guessing its time zone.
 */
export function instant(value: string | undefined): number | null {
  const trimmed = (value ?? "").trim().replace(/^["']|["']$/g, "").trim();
  if (!trimmed || !HAS_OFFSET_RE.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function surveyId(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim().replace(/^["']|["']$/g, "").trim();
  return SURVEY_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * The two-wave plan's settings, or null when it is off (nobody is on it).
 *
 *   QUALTRICS_TWO_WAVE_FROM    instant with an offset, e.g. 2026-11-30T00:00:00-07:00.
 *                              Required: without it the plan is off.
 *   QUALTRICS_START_SURVEY_ID    SV_… of the Start survey
 *   QUALTRICS_MIDWEEK_SURVEY_ID  SV_… of the mid-week check-in
 *   QUALTRICS_MIDWEEK_OPENS_AT   instant MIDWEEK opens for everyone (optional)
 *   QUALTRICS_END_SURVEY_ID      SV_… of the End survey
 *   QUALTRICS_END_OPENS_AT       instant END opens for everyone (optional)
 *
 * A wave whose survey ID is missing or malformed stays closed rather than
 * opening with a broken link.
 */
export function twoWaveConfig(env: Env = process.env): TwoWaveConfig | null {
  const fromMs = instant(env.QUALTRICS_TWO_WAVE_FROM);
  if (fromMs === null) return null;
  return {
    fromMs,
    startSurveyId: surveyId(env.QUALTRICS_START_SURVEY_ID),
    midweekSurveyId: surveyId(env.QUALTRICS_MIDWEEK_SURVEY_ID),
    endSurveyId: surveyId(env.QUALTRICS_END_SURVEY_ID),
    midweekOpensAtMs: instant(env.QUALTRICS_MIDWEEK_OPENS_AT),
    endOpensAtMs: instant(env.QUALTRICS_END_OPENS_AT),
  };
}

/** The waves a participant gets, by when they enrolled. */
export function surveyPlanFor(enrolledAt: string, config: TwoWaveConfig | null): readonly QualtricsWave[] {
  const enrolled = Date.parse(enrolledAt);
  return config && Number.isFinite(enrolled) && enrolled >= config.fromMs ? TWO_WAVE_PLAN : FOUR_WAVE_PLAN;
}

interface WaveDefinition {
  /** Empty for two-wave surveys: their IDs come from twoWaveConfig. */
  surveyId: string;
  /** Neutral, participant-facing title (IRB: no mention of privacy as the focus). */
  title: string;
  minutes: number;
}

export const WAVE_DEFINITIONS: Readonly<Record<QualtricsWave, WaveDefinition>> = {
  T0: { surveyId: "SV_1S8rDGSfWLNvAAC", title: "Start-of-study survey", minutes: 4 },
  T1: { surveyId: "SV_3gDCnJc7b5BRa50", title: "First check-in", minutes: 3 },
  // Earlier enrollees keep the title they had before the find rule: see waveTitle.
  MID: { surveyId: "SV_2ueC01ALd6ulahE", title: "Check-in survey", minutes: 1 },
  T2: { surveyId: "SV_54maen9G7fb4g3Y", title: "End-of-study survey", minutes: 4 },
  START: { surveyId: "", title: "Start-of-study survey", minutes: 8 },
  // Two open-ended questions. Title must differ from every other two-week
  // title: open-survey bell items are deduped on title.
  MIDWEEK: { surveyId: "", title: "Mid-study check-in", minutes: 3 },
  END: { surveyId: "", title: "End-of-study survey", minutes: 9 },
};

/** MID's title before the find rule (PR #9), kept for earlier enrollees. */
export const MID_WEEK2_TITLE = "Week 2 check-in";

/**
 * A wave's participant-facing title. Earlier enrollees keep "Week 2 check-in"
 * for MID: it opens on day 14 for them, and the bell items already sent use
 * it (bell items are deduped on title).
 */
export function waveTitle(wave: QualtricsWave, enrolledAt: string): string {
  if (wave === "MID" && !findGatedSurveys(enrolledAt)) return MID_WEEK2_TITLE;
  return WAVE_DEFINITIONS[wave].title;
}

/** The Qualtrics survey behind a wave, or null when it has not been set up. */
export function surveyIdFor(wave: QualtricsWave, config: TwoWaveConfig | null): string | null {
  if (wave === "START") return config?.startSurveyId ?? null;
  if (wave === "MIDWEEK") return config?.midweekSurveyId ?? null;
  if (wave === "END") return config?.endSurveyId ?? null;
  return WAVE_DEFINITIONS[wave].surveyId;
}

export interface ParticipantSurveyState {
  participantCode: string;
  enrolledAt: string;
  midSurvey: boolean | null;
  peouBlock: boolean | null;
  /** First time this participant saw the privacy settings (any privacy_view). */
  firstPrivacyViewAt: string | null;
  /**
   * When each distinct find was completed at or after enrolling, ascending.
   * Missing or empty means no finds yet, so MID and T2 wait (T2 still opens
   * at its day fallback).
   */
  findCompletedAts?: readonly string[];
  /**
   * The same, for finds in The Getaway only (lib/hunts/second-hunt). T2 needs
   * T2_SECOND_HUNT_FINDS of them.
   */
  secondHuntFindCompletedAts?: readonly string[];
  /** Waves the participant marked as finished in the app. */
  markedDone: ReadonlySet<QualtricsWave>;
}

export type WaveStatus = "not_yet" | "open" | "done" | "not_assigned";

export interface WaveView {
  wave: QualtricsWave;
  title: string;
  minutes: number;
  status: WaveStatus;
  /** When the wave opens/opened; null when it depends on an event not yet seen. */
  opensAt: string | null;
  /** Link with sid/src/peou; the client adds platform and app_version. */
  url: string | null;
}

/** When the participant completed their nth distinct find, or null before that. */
function nthFindAt(completedAts: readonly string[] | undefined, n: number): string | null {
  return completedAts && completedAts.length >= n ? completedAts[n - 1] : null;
}

/**
 * When a wave opens for this participant. Null when it is not known yet, will
 * never open, or the wave is not part of the participant's plan.
 */
export function waveOpensAt(
  wave: QualtricsWave,
  state: Pick<
    ParticipantSurveyState,
    "enrolledAt" | "midSurvey" | "firstPrivacyViewAt" | "findCompletedAts" | "secondHuntFindCompletedAts"
  >,
  t2Day: number = t2OpenDay(),
  config: TwoWaveConfig | null = twoWaveConfig(),
  getawayFromMs: number = t2GetawayFromMs()
): string | null {
  const enrolled = new Date(state.enrolledAt).getTime();
  if (!Number.isFinite(enrolled)) return null;
  if (!surveyPlanFor(state.enrolledAt, config).includes(wave)) return null;
  switch (wave) {
    case "T0":
      return new Date(enrolled).toISOString();
    case "T1":
      return state.firstPrivacyViewAt;
    case "MID":
      if (!findGatedSurveys(state.enrolledAt)) {
        // Before the find rule: day 14, for the mid_survey half only.
        return state.midSurvey ? new Date(enrolled + MID_OPEN_DAY * DAY_MS).toISOString() : null;
      }
      return nthFindAt(state.findCompletedAts, MID_OPEN_FINDS);
    case "T2": {
      const fallback = enrolled + t2Day * DAY_MS;
      if (!findGatedSurveys(state.enrolledAt)) return new Date(fallback).toISOString();
      // Both counts only grow, so T2 opens at the later of the 6th find and
      // the 2nd find in The Getaway.
      const sixth = nthFindAt(state.findCompletedAts, T2_OPEN_FINDS);
      // Grandfathered: 6 finds before the Getaway rule went live.
      if (sixth && Date.parse(sixth) < getawayFromMs) {
        return new Date(Math.min(Date.parse(sixth), fallback)).toISOString();
      }
      const secondHunt = nthFindAt(state.secondHuntFindCompletedAts, T2_SECOND_HUNT_FINDS);
      const byFinds = sixth && secondHunt ? Math.max(Date.parse(sixth), Date.parse(secondHunt)) : Number.NaN;
      return new Date(Number.isFinite(byFinds) ? Math.min(byFinds, fallback) : fallback).toISOString();
    }
    case "START": {
      const fallback = enrolled + START_FALLBACK_HOURS * HOUR_MS;
      const viewed = state.firstPrivacyViewAt ? Date.parse(state.firstPrivacyViewAt) : Number.NaN;
      return new Date(Number.isFinite(viewed) ? Math.min(viewed, fallback) : fallback).toISOString();
    }
    case "MIDWEEK": {
      // Stays open once open (like every wave): it does not close when END opens.
      const scheduled = config?.midweekOpensAtMs ?? enrolled + MIDWEEK_FALLBACK_DAY * DAY_MS;
      return new Date(Math.max(scheduled, enrolled + MIDWEEK_MIN_HOURS_AFTER_ENROLLING * HOUR_MS)).toISOString();
    }
    case "END": {
      const scheduled = config?.endOpensAtMs ?? enrolled + END_FALLBACK_DAY * DAY_MS;
      return new Date(Math.max(scheduled, enrolled + END_MIN_HOURS_AFTER_ENROLLING * HOUR_MS)).toISOString();
    }
  }
}

/** Qualtrics link for one wave, carrying the Study ID. Null when the wave's survey is not set up. */
export function buildSurveyUrl(
  wave: QualtricsWave,
  participantCode: string,
  opts: { peouBlock?: boolean | null; platform?: string; appVersion?: string | null } = {},
  config: TwoWaveConfig | null = twoWaveConfig()
): string | null {
  const id = surveyIdFor(wave, config);
  if (!id) return null;
  const params = new URLSearchParams({ sid: participantCode, src: "app" });
  if (opts.platform) params.set("platform", opts.platform);
  if (opts.appVersion) params.set("app_version", opts.appVersion);
  if (wave === "T2" && opts.peouBlock) params.set("peou", "1");
  return `${QUALTRICS_HOST}/jfe/form/${id}?${params.toString()}`;
}

/** Every wave of the participant's plan, with its status at `now`. */
export function surveyWaves(
  state: ParticipantSurveyState,
  now: Date = new Date(),
  t2Day: number = t2OpenDay(),
  config: TwoWaveConfig | null = twoWaveConfig()
): WaveView[] {
  return surveyPlanFor(state.enrolledAt, config).map((wave) => {
    const def = WAVE_DEFINITIONS[wave];
    const base = { wave, title: waveTitle(wave, state.enrolledAt), minutes: def.minutes };
    // Earlier enrollees: MID is for the mid_survey half only, as before the find rule.
    if (wave === "MID" && !findGatedSurveys(state.enrolledAt) && state.midSurvey !== true) {
      return { ...base, status: "not_assigned" as const, opensAt: null, url: null };
    }
    const opensAt = waveOpensAt(wave, state, t2Day, config);
    if (state.markedDone.has(wave)) {
      return { ...base, status: "done" as const, opensAt, url: null };
    }
    const due = opensAt !== null && new Date(opensAt).getTime() <= now.getTime();
    // A wave is only open when there is a survey to send the participant to.
    const url = due ? buildSurveyUrl(wave, state.participantCode, { peouBlock: state.peouBlock }, config) : null;
    return { ...base, status: url ? ("open" as const) : ("not_yet" as const), opensAt, url };
  });
}

/**
 * The waves a participant is shown on their study page. A wave whose survey
 * is not configured yet (two-week IDs come from the environment) is left out:
 * otherwise it reads "Opens <date>" and then never opens. A wave already
 * marked finished stays listed. Pilot (four-wave) IDs are built in, so the
 * pilot list is unchanged. Researcher views use surveyWaves directly.
 */
export function participantVisibleWaves(
  waves: readonly WaveView[],
  config: TwoWaveConfig | null = twoWaveConfig()
): WaveView[] {
  return waves.filter((w) => w.status === "done" || surveyIdFor(w.wave, config) !== null);
}

export function isQualtricsWave(value: unknown): value is QualtricsWave {
  return typeof value === "string" && (QUALTRICS_WAVES as readonly string[]).includes(value);
}
