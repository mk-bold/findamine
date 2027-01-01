# Hunt writer

The writer turns a [plan](HUNT_PLANNER.md) into a finished [hunt file](HUNT_FILE_FORMAT.md). A small, cheap model such as Claude Haiku writes one small piece at a time. Code decides what comes next, builds each prompt, checks each answer and joins the result.

The command calls no model and needs no API key. **You, a coding agent, carry the prompts and answers.**

## Run it

You need Node 22.15 or newer and `npm ci`. Keep runs in `hunt-runs/`, which git ignores, or outside the repo. **This repo is public and a run holds the answers.**

1. Start. The options are the same as for `plan-hunt.mjs`.

   ```bash
   node scripts/write-hunt.mjs start --run hunt-runs/first --pack byu-provo --stops 5 --minutes 45 --seed 7
   ```

2. Ask what to do next.

   ```bash
   node scripts/write-hunt.mjs next --run hunt-runs/first --list
   ```

   This lists each open piece, its try and a prompt file. Everything listed can be done at the same time. Without `--list` it prints the prompts themselves.

3. Give each prompt to its own **new** subagent on the small model. Say something like this, and nothing about the hunt:

   > Read only the file `<prompt file>` and do what it says. Write the JSON it asks for to `<answer file>`. Open no other file and run no commands.

   A new subagent each time matters. The readers must not have seen the story, the plan or each other's answers. Don't improve an answer yourself.

4. Hand in each answer. `--answer -` reads it from standard input.

   ```bash
   node scripts/write-hunt.mjs submit --run hunt-runs/first --piece clue-2 --answer answer.json
   ```

   If it isn't accepted, the notes say why. Run `next` again: the prompt now holds the answer and the notes. Give it to a new subagent.

5. Repeat from step 2 until `next` says every piece is in. Then:

   ```bash
   node scripts/write-hunt.mjs finish --run hunt-runs/first
   node scripts/import-hunt.mjs hunt-runs/first/hunt.json
   ```

   `finish` writes `hunt.json` and `report.md`. The second command is a dry run. Give the report to a person.

A run can stop at any point. `status` shows where it stands, and `next` carries on from there.

Exit codes: 0 done, 1 the answer or the hunt isn't good enough yet, 2 the command is wrong. A command that exits with 2 stores nothing and uses no try.

## The pieces

The story comes first, in plain words. Nothing is styled until somebody who knows nothing about it can follow it.

| Piece | What it is |
|---|---|
| `premises` | Three premises. The seed deals out the shape of each and who tells it. Each has one plain sentence, two people, one object, what really happened, and what the player decides at the end |
| `pick` | A reader compares them and keeps one |
| `voice` | How the narrator sounds |
| `beats` | For each stop, in plain notes: what somebody says they did there with the object, what the real fact shows about that, and why the player goes on. Code says at which stops the fact catches somebody out, and at which one it backs them up, so the answer stays open |
| `outline` | A reader retells the beats and says where they got lost. `beats-2` and `beats-3` mend it |
| `frame` | Title, description, theme and opening |
| `clue-N` | A clue and two hints. Code adds the third, the name |
| `challenge-N` | Everything else at the stop |
| `facts-N` | A reader compares the stop with its facts, and quotes what they don't support and any feelings or words given to a real person |
| `quiz-N` | A reader answers a graded question, and names any other answer that could be defended |
| `correct-clue-N`, `correct-challenge-N` | The piece again, with what those two found put right. **Then both read it again** (`facts-N-2`, `quiz-N-2`) |
| `judge`, `rewrite`, `compare` | A reader quotes the flattest line. It is written again, and another reader keeps the better one without knowing which is new |
| `cold-1`, `cold-2` | A reader who sees only what a player sees says who wants what, what their job is, what each stop told them and how it ended. Code compares that with the beats, and with what really happened |
| `recast-...` | The pieces that lost the cold reader, written again. At most three |
| `solve-N` | A reader sees the clue and the pack's place names, and names the place. If they are wrong they get hint 1 (`solve-N-hint-1`), then hint 2 |
| `fix-N`, `recheck-N` | New hints when nobody could solve it, tried once more |

A stop whose words changed after its fact reader saw them is read again, whoever changed them. After two corrections, what is still wrong goes in the report for a person.

## Checks

Code checks every answer when it is handed in:

- the shape of the JSON
- the story: two named people at most, a sentence that says what "you" do, an ending the player writes, a last question that says what really happened, and beats where a person does something with the object instead of reciting a fact
- the [quality checker](HUNT_QUALITY_RUBRIC.md)'s rules
- numbers, names, directions and things to see that weren't supplied
- feelings or quotes given to real people, and hints that lead to something on the stop's avoid list
- that the clue or challenge uses the stop's odd detail, that the task comes first, and that the player is told what they found out
- answers lifted from the primer, wrong answers that tempt nobody, and questions that do the thinking for the player
- lines copied from the prompt or repeated at another stop
- habits that sound like AI: groups of three, "not just X but Y", whispering walls, neat endings, clues that open alike. They are in `src/lib/hunts/writer/habits.ts`

A `must` note is never let through. A `should` note is about weak writing.

Each piece gets three tries. The second shows the writer its answer and the notes. The third starts again from nothing, because a small model keeps patching its own answer. After that, the best try with only `should` notes is used, and the report lists the notes. If every try has a `must` note, a person has to write the piece:

```bash
node scripts/write-hunt.mjs submit --run hunt-runs/first --piece clue-2 --answer mine.json --person
```

A person can also replace any piece of writing this way after it was accepted, then run `finish` again. The model never rewrites a person's words, and the readers aren't asked again.

## What it can't do

- Nothing compares the stops with each other for contradictions. A cold reader asked to do it missed a real one. When a stop is corrected, the later ones may still say the old thing, and the report says so.
- Code compares words. A false claim made of true words gets past it, and the fact reader is a small model that misses things. **A person has to read each stop against its facts.**
- The cold reader is a small model too. It can say a story is clear when a person would find it thin.
- The solver reads place names, not the campus. "Solved" means the clue fits that name better than the others.
- Nobody has walked it. The report lists what to check on foot.
- The judge finds the flattest line. It can't tell whether the hunt is good.

## Changing it

The prompts are in `src/lib/hunts/writer/prompts/`. Rules for all writing are stated once, in `house-rules.md`. `{{name}}` marks what code fills in. The examples are invented: never put a line from a real hunt there. The numbers are in `limits.ts`, and all are first guesses.
