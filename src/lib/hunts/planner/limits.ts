import { STOP_COUNT } from "@/lib/hunts/quality/thresholds";

/**
 * Every number the planner uses that the quality checker doesn't. All are
 * first guesses. Walk, time, variety and on-site limits come from
 * quality/thresholds.ts, so a plan is judged by the numbers it was made with.
 */

/** Same range the checker gives full marks. It also keeps the shortest-route search small. */
export const PLAN_STOPS = { min: STOP_COUNT.idealMin, max: STOP_COUNT.idealMax };

export const PLAN_MINUTES = { min: 10, max: 240 };

export const MAX_PLANS = 20;

/** The computed time may miss the time asked for by this share. The plan always states the computed time. */
export const MINUTES_TOLERANCE = 0.15;

/** Sets of places to try before giving up. */
export const MAX_ATTEMPTS = 1000;

/** The best of this many good routes wins. More would steer every seed to the same plan. */
export const ROUTES_TO_COMPARE = 10;

/** Mixes of challenges to try on each route. */
export const CHALLENGE_TRIES = 40;

/** Seeds to try for each plan asked for, before saying there aren't enough different ones. */
export const SEEDS_PER_PLAN = 25;

/** Two plans in one batch differ by at least this many places. */
export const MIN_DIFFERENT_PLACES = 2;

/** How much to trust a detail, by its weakest fact. Low-confidence facts are never used. */
export const CONFIDENCE_STRENGTH = { high: 1, medium: 0.6 } as const;
/** Taken off when a fact comes with a warning the writer has to respect. */
export const NOTE_PENALTY = 0.1;
/** Share of a place's strength that comes from having a second good detail to choose from. */
export const SECOND_DETAIL_SHARE = 0.3;
/** For places that are partly indoors with no confirmed hours: a player may find a locked door. */
export const UNKNOWN_HOURS_FACTOR = 0.8;

/** One quiet, respectful stop suits a light story; two would fight with it. */
export const MAX_RESPECTFUL_STOPS = 1;
/** One long writing task is enough. */
export const MAX_CREATIVE_STOPS = 1;

/** Fewer than three things to order is a coin toss. */
export const ORDER_ITEMS = { min: 3, max: 5 };
export const WRONG_ANSWERS = 2;
export const CALLBACK_STOPS = 2;

/** How much more often to pick an odd detail and a sight that belong together. */
export const FITTING_SIGHT_WEIGHT = 10;
/** How much more often to pick a sight that is already confirmed. */
export const CONFIRMED_SIGHT_WEIGHT = 3;
