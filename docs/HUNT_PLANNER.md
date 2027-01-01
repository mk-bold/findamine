# Hunt planner

The planner turns a [place pack](PLACE_PACKS.md) into a plan for a hunt. Code picks the places, route, times, challenges, facts and answers. What is left for a writer, human or AI, is small pieces of story.

```bash
node scripts/plan-hunt.mjs --pack byu-provo --stops 5 --minutes 45 --seed 7
```

It reads the pack and nothing else: no network, database or AI. The same command on the same pack always gives the same plan. Change the seed for a different one.

| Option | Meaning |
|---|---|
| `--pack` | A pack's id, or the path of a pack file |
| `--stops` | 4 to 8 |
| `--minutes` | The time you want. The plan comes within 15% and states its own computed time |
| `--seed` | Any whole number |
| `--start` | Begin at this place |
| `--exclude` | Places to leave out, separated by commas |
| `--include` | Places to allow even though the pack has them on `hold` |
| `--audience` | `adults` (default), `teens`, `kids`, `family` or `all`. Sets the walking limit and the reading level |
| `--count` | Up to 20 plans, each with at least two places the others don't have. Every plan shows its own seed |
| `--json` | The full plans, as `{"plans": [...]}` |

Exit codes: 0 done, 1 no plan fits (it says why), 2 the command or the pack is wrong.

**This repo is public.** Don't commit a plan you mean to use: it holds the answers.

## What a plan promises

- The route is the shortest walk through its stops. No leg is over 650 m, and the total stays within the checker's limit for the audience.
- Times come from the [quality checker](HUNT_QUALITY_RUBRIC.md)'s own time model, so the two can't disagree.
- No two stops are close enough for both to unlock from one spot.
- Challenges are varied, and at least half need the player there. The last stop is a writing challenge, so the story ends in the player's own words.
- A graded answer always comes from a high-confidence fact with no warning note. Something to see is never a graded answer, because the pack doesn't hold those answers.
- A graded answer comes from a fact behind one of the place's odd details, never from a stray count, and the stop then uses that detail. A sight that belongs to the detail is preferred.
- Places with firm, odd details come up more often.
- Places on `hold`, places of worship, and anything in `doNotUse` are left out. There is at most one `respectful` stop, and it never gets a creative writing task.
- Safety notes are written by code from the pack's hazard flags.

## What a person still has to do

Each stop lists `walkChecks`. A pin that came from a map has to be stood on. A sight marked `needsWalk` has to be seen. Where a place is partly indoors with unknown hours, someone has to check that players can do the stop. The planner can't read a pack's free-text notes, so read `avoid` and `accessNotes` too.

## From a plan to a hunt file

To write a hunt, use [`write-hunt.mjs`](HUNT_WRITER.md), which does all of this for you.


Each stop's `file` holds the parts of the [hunt file](HUNT_FILE_FORMAT.md) that are decided. `write` lists what is missing, with a short instruction for each piece. `fillPlan(plan, writing)` in `src/lib/hunts/planner/fill.ts` joins the two and returns a checked hunt file:

- The writing holds `title`, `description`, `theme`, `narrative` and `stops`. The slots in each stop's `write` are its keys.
- The writer can't change a place, a number, an order, a source or a time. Unknown keys are errors.
- Code adds the third clue hint (the place's name), puts the options in order, and adds the dated list to an ordering primer.
- Code adds the OpenStreetMap credit to the description, because the license asks for it wherever the pins are shown.

A filled plan is not a finished hunt. Run `check-hunt-quality.mjs` on it, then import it as a draft.

The planner's numbers are first guesses. They are in `src/lib/hunts/planner/limits.ts`.
