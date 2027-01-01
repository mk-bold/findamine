# What makes a good hunt

A good hunt is detailed, has personality and feels like a person made it. In practice that means:

- a character or a mystery, with something at stake
- one specific, odd detail at every stop
- challenges that belong to the story
- an ending that pays off
- no stock AI phrases

A clue that does this: "First sighting: Belle slipped into a big modern building where people stand very still and stare at the walls. Getting in is free. Getting her out is harder."

A checker reads each hunt and reports three things: rules it breaks, two scores out of 100, and questions only a reader can answer. It is ordinary code, with no AI in it, so the same hunt always gets the same report.

**Every number below is a first guess.** None has been tested against hunts people played and rated. They are all in `src/lib/hunts/quality/thresholds.ts`, each with its reason, so they can be adjusted as ratings come in.

## The result

| Result | Meaning |
|---|---|
| Fail | The hunt breaks at least one must-pass rule. |
| Needs review | No rule is broken, but code has a doubt it can't settle, such as a graded fact it could not confirm. Someone has to look. |
| Pass | Every must-pass rule is met. It can still be dull; see the scores and the reader questions. |

## Must-pass rules

A hunt fails only when code is sure something is wrong. "I could not work it out" is a question for a reader, not a failure.

| Rule | What it asks |
|---|---|
| `required-field` | Title, description, audience, and each stop's place, clue and challenge are filled in. |
| `valid-pin`, `valid-radius` | Each stop has a real map position and an arrival radius phones can detect (15 to 1,000 m). |
| `safety-note` | A stop marked as near traffic, near water, steep, unlit or with limited hours has a safety note. |
| `safety-text` | Nothing asks players to climb, enter water, go onto roads or rails or private ground, play at night, touch animals, eat or drink, approach strangers, or break a law. No stop is a K-12 school or daycare. No text promises a spot is safe. |
| `language-filter` | The text passes the app's own language filter. |
| `one-answer` | Exactly one answer is right, and the app's own grader agrees. |
| `clue-hint-count` | Three clue hints. |
| `clue-names-place`, `hint-names-place` | The clue and the first two hints don't name the place, in part or by its initials ("Maeser", "HBLL"). "The library" is fine, and so is a street, including grid addresses like "Ninth East". The second hint may say who the place is named for ("It's named for Karl G. Maeser"), but not the place's name ("the Maeser Building"). |
| `hint-gives-answer` | Only the last challenge hint may give the answer. |
| `fact-unsupported` | A graded question about the past ("Who founded it?") comes with something to answer it from: a primer by that stop, numbers in the question, or a listed source. |
| `fact-contradicted` | When a question asks for the earliest first, the order doesn't run against the primer's own dates or times. |
| `untried-challenge` | No team debate, data collection, sketch or audio challenges until real players have tried them. |

Notes that make a hunt "needs review":

- `fact-unverified`: the answer is not clearly in a primer and doesn't follow from one sum. Listing a source doesn't settle it, because code never opens sources. Two-step sums and paraphrases land here. An order counts as confirmed when a primer gives dates or clock times that run forward, or lists the items in that sequence.
- `fact-on-site`: nothing in the hunt backs up the answer, but a player may be able to see it there ("How many columns are on the front?"). Someone has to confirm it at the place.
- `typed-key-long`: a typed answer longer than three words, which must be matched exactly.
- `safety-text`, `clue-names-place`, `hint-names-place` and `hint-gives-answer`, when the wording could be innocent ("trains run along the tracks").

Notes that change nothing: `primer-names-place` (players read the primer before the clue, so a name there gives the stop away unless the hunt is on `easy`), `fact-computed` (shows the sum it found), `hazard-flag-suggested`, `open-number` (any number is accepted), `ordering-commas` and `concrete-detail` (the clue has no number, name, color, material or sound). Plain words can still make the best clue in the hunt, so `concrete-detail` never costs points; the `odd-detail` question below decides.

## Playability score

Can people play it and enjoy the walk?

| Rule | Full marks |
|---|---|
| `stop-count` | 4 to 8 stops |
| `walk-distance` | Up to 3.2 km for adults and teens, 2.4 km for families, 1.6 km for kids |
| `longest-leg` | No walk between stops over 650 m |
| `duration-honest` | Stated time is within 25% of the walk plus the time each challenge takes |
| `backtracking` | Route is at most 1.2 times the shortest one with the same start and finish |
| `challenge-variety` | Three kinds of challenge in a five-stop hunt |
| `on-site-share` | At least half the challenges need you to be there. A suggestion: missing it lowers this score and never fails a hunt |
| `hint-ladder` | The last clue hint is the most specific |
| `challenge-hints` | At least three hints per challenge |
| `reading-level` | Adults: US grade 10 or easier. Teens 8, families 7, kids 5 |
| `clue-length` | Adults: 12 to 50 words. Shorter for younger players |

## Personality score

**Use this score to filter out flat writing, not to rank hunts.** These are signs in the text. They catch generic writing. **They can't show that a hunt is good**, so a high score still needs the reader questions below.

| Rule | Full marks |
|---|---|
| `stock-phrases` | No "hidden gem", "step back in time", "embark on" and similar |
| `clue-openings` | No more than two clues in five start with the same word |
| `story-thread` | Words from the story come back at four stops in five |
| `final-callback` | The last stop uses at least two things from earlier stops |
| `generic-title` | The title isn't just the place or "... Scavenger Hunt" |

The two scores are never combined. A hunt that walks well and says nothing should not look average.

## Questions for a reader

Code returns these as a list and never scores them. A person, or later a model, answers from 1 to 5. The middle numbers fall between the descriptions.

| Question | 1 | 3 | 5 |
|---|---|---|---|
| `stakes`: Is there a character or mystery with something at stake? | A list of places | There is a story, but nothing is lost if you stop | You want to know what happens |
| `voice`: Does it sound like one particular person wrote it? | Brochure or AI | Clear but anonymous | You could pick this writer out of a line-up |
| `payoff`: Does the last stop resolve the story? | It just stops | It wraps up, but could end any hunt | The ending only works because of the earlier stops |
| `odd-detail` (each stop): Does it hang on one odd, true detail? | Could be any building | A real detail, but the obvious one | You would tell a friend about it |
| `challenge-fits` (each stop): Does the challenge move the story on? | A quiz question dropped in | Same topic as the story | Solving it is the next step in the story |

These need a yes or a no:

- `single-answer`: could a fair player defend a wrong option?
- `fact-true`: is the graded answer right? Asked when code could not confirm it.
- `answer-on-site`: is the answer right, and can a player see it from the stop?
- `source-backs-fact`: does the listed source say so? Code does not open sources.
- `safe-to-do`: is this instruction safe and allowed? Asked when the wording is unclear.
- `hint-leaks`: does an early hint still leave something to work out?
- `names-place`: is a word from the place's name used as an ordinary word?
- `typed-answer`: would everyone who knows the answer type it the same way?

## What the checker can't do

- It matches words and numbers, not meaning. A fact can be in the primer and still be false.
- It doesn't know the place. It can't tell whether a detail is real, a door is open or a path exists. The map check, the publish checklist and hunt review still apply.
- Safety rules catch common wording, not every wording.
- Distances are straight lines plus 30%. Hunts with drives between stops will look too long to walk.

## Running it

```bash
node scripts/check-hunt-quality.mjs hunts.json          # readable report
node scripts/check-hunt-quality.mjs hunts.json --json   # for other programs
```

The file holds one hunt, a list, or `{"hunts": [...]}`, in the shape used in `supabase/seed/st_george_hunts.sql`. Each stop may also have `hazard_flags`, `fact_sources` and `aliases` (other names for the place). The command exits with 1 if a must-pass rule is broken and 2 if the file can't be read.
