# Hunt files

One JSON file describes one complete hunt. You, or an AI agent, write it, check it, and import it as a **draft**. Someone then opens the draft in the app, walks the route and publishes it as usual.

Start from [examples/lantern-row.hunt.json](examples/lantern-row.hunt.json). It passes the quality checker. Its places are invented and its pins are in the open ocean.

If there is a [place pack](PLACE_PACKS.md) for the area, [the hunt planner](HUNT_PLANNER.md) can choose the places, route, times and answers first.

**This repo is public.** Don't commit the file for a real hunt: it holds every answer. Keep it outside the repo.

## Check, then import

```bash
node scripts/import-hunt.mjs my-hunt.json
```

This is a dry run. It checks the format, runs the [quality checker](HUNT_QUALITY_RUBRIC.md) and shows what would be stored. It uses no database and no network. For the checker's report alone, `check-hunt-quality.mjs` reads the same file.

```bash
node scripts/import-hunt.mjs my-hunt.json --write --owner <user id> --project-ref <ref>
```

This writes the draft, through your Supabase CLI login (`npx supabase login`). **Writing to the live database needs a maintainer's go-ahead each time.** Both flags are required and have no default. The command prints the database host before it sends anything.

It refuses when:

- a must-pass rule fails
- OpenStreetMap puts a pin on a rail line or highway, or near water, a school or homes without a safety note
- OpenStreetMap can't be reached (try again later)
- the owner's account isn't active
- the owner may not build hunts. Admins and researchers always may. Adult, parent, teacher and hunt creator accounts need hunt building access that hasn't been revoked. Teens and children never may
- the database doesn't have the table that records that access (migration 104)
- the owner hasn't accepted the creator agreement in the app (admins and researchers don't need to)

An import is all or nothing. It never publishes, and never submits a hunt for review.

Exit codes: 0 done, 1 refused or failed, 2 the command or the file is wrong.

### Running it again

The `key` decides which hunt the file is. With the same key:

| The hunt in the app | What happens |
|---|---|
| Doesn't exist | A draft is created |
| Is an untouched draft from this command, and the file is the same | Nothing |
| Is an untouched draft from this command, and the file changed | Its stops and settings are replaced |
| Was edited, published, played or deleted in the app, or has another owner | Refused |

Adding a cover photo or a schedule counts as an edit, so finish the file first.

## Hunt

Unknown keys are errors, so typos don't get lost.

| Key | Required | Notes |
|---|---|---|
| `format_version` | yes | `1` |
| `key` | yes | Lower-case words and hyphens. Never change it once imported |
| `title`, `description` | yes | |
| `audience` | yes | `kids`, `teens`, `adults`, `family` or `all` |
| `minutes` | yes | The time players are told |
| `region` | yes | City or area |
| `theme`, `narrative` | yes | The story in a few words, and its premise: who, and what is at stake |
| `stops` | yes | In order |
| `domains` | | Any of `science_nature`, `math_real_world`, `geography_maps`, `critical_thinking`, `reading_writing`, `history_community` |
| `grade_min`, `grade_max` | | 0 to 16. Set from the audience if left out |
| `progression` | | `mixed` (default), `ascending`, `descending`, `plateau` |
| `play_mode` | | `solo` (default), `team_assigned`, `team_self_select`, `team_random`, `team_ai_smart`, `team_custom_multi_dim` |
| `min_team_size`, `max_team_size`, `max_teams` | | Team hunts only |
| `identity_mode` | | `codename_assigned` (default), `codename_chosen`, `real_name` |
| `allow_late_join` | | `false` by default |
| `meta` | | Settings, below |

The map's center and radius are worked out from the pins.

`meta` settings, all optional:

- `clue_delivery`: `fixed_order` (default), `random_order` or `all_at_once`. With the last two, a primer only backs up facts at its own stop.
- `navigation_help`: `medium` (default: the clue and a hot/cold meter), `easy` (adds a map with the stop marked and named, so nobody has to solve the clue; good for young kids) or `hard` (the clue only)
- `scoring_mode`: `standard`, `binary`, `lenient` or `mastery`
- `scoring_solve_window_min`: 5 to 1440
- `daylight_only`, `hide_scores`, `hide_leaderboard`, `hide_timer`, `growth_only_feedback`: true or false

## Stop

| Key | Required | Notes |
|---|---|---|
| `place` | yes | Its name |
| `aliases` | | Other names for it, so the checker can catch them in clues |
| `lat`, `lng` | yes | The spot where players should stand |
| `radius` | yes | Meters, 15 to 1000. Being inside it counts as arriving |
| `loc_type` | | `park`, `water`, `mountain`, `urban`, `farm`, `forest`, `campus`, `historic`, `trail`, `field` or `any` (default) |
| `safety` | | A note players see on the way, up to 500 characters |
| `hazard_flags` | | `near_traffic`, `near_water`, `steep_or_uneven`, `unlit_at_night`, `limited_hours`, `permission_obtained`. All but the last need a `safety` note |
| `domain` | | One of the `domains` above |
| `clue`, `hints` | yes | The checker wants exactly three hints, and only the last may name the place |
| `hot_cold` | | Show the hot/cold meter. `true` by default |
| `scaffolding` | | `high`, `medium` (default) or `low` |
| `primer` | | `title`, `text` and optional `items`: what a player reads first, before the clue, so it must not give the place away |
| `reading_check` | | `{"questions": [{"question", "options", "correct_answer"}]}`, about the primer |
| `task_title`, `type`, `content` | yes | The challenge, below |
| `fact_sources` | | Where graded facts come from, below |

### Challenge

`content` always has a `question`, and up to four `hints`. The rest depends on `type`:

| `type` | Also in `content` |
|---|---|
| `multiple_choice` | `options`, `correct_answer` (one of the options) |
| `numeric_entry` | `correct_answer`, and optional `unit` and `placeholder` |
| `sorting_ordering` | `items`, `correct_order` (the same items) |
| `short_text`, `creative_writing`, `data_collection`, `team_debate` | Optional `correct_answer` |
| `photo_observation`, `sketch_draw`, `audio_response` | Nothing: a key could never match |

Without a `correct_answer`, any real answer counts. Every type with a `correct_answer` can also have `partial_answers`, such as `{"46": 0.5}`. Write those keys in lower case.

The checker currently refuses `team_debate`, `data_collection`, `sketch_draw` and `audio_response`, because real players haven't tried them yet.

### Fact sources

Quote the fact, and say where it comes from: a web page, or the day someone saw it at the stop.

```json
"fact_sources": [
  { "url": "https://example.com/ferry-office", "fact": "The last ferry sailed in 1951." },
  { "visited": "2026-12-01", "fact": "The door has a brass fish for a handle." }
]
```

Nothing opens the page, so **listing a source never makes a stop pass**. If the primer or the numbers in the question don't confirm the answer, the hunt needs review and a person has to compare the two. Sources are stored where only the hunt's editors can see them.

## What the file leaves out

Set these in the app after the import: cover photo, schedule, assigned clue orders, branching paths, study settings, and pictures or video in primers.
