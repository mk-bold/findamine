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

| Piece | What it is |
|---|---|
| `premises` | Three premises. The seed deals out who might be talking, so runs don't all sound alike |
| `pick` | A reader compares them and keeps one |
| `voice`, `beats` | How the narrator talks; what changes at each stop, and a small thing planted early for the ending |
| `frame` | Title, description, theme and opening |
| `clue-N` | A clue and two hints. Code adds the third, the name |
| `challenge-N` | Everything else at the stop |
| `facts-N` | A reader compares the stop with its facts and quotes what they don't support |
| `correct-clue-N`, `correct-challenge-N` | The piece again, without those lines |
| `judge-1`, `judge-2` | A reader who isn't told who wrote it compares the stops and quotes the flattest line |
| `rewrite-R`, `compare-R` | That piece again. Another reader sees old and new as X and Y, and the better one stays |
| `solve-N` | A reader sees the clue and the pack's place names, and names the place. If they are wrong they get hint 1 (`solve-N-hint-1`), then hint 2 |
| `fix-N`, `recheck-N` | New hints when nobody could solve it, tried once more |

## Checks

Code checks every answer when it is handed in:

- the shape of the JSON
- the [quality checker](HUNT_QUALITY_RUBRIC.md)'s rules
- numbers, names, directions and things to see that weren't supplied
- that the clue or challenge uses the stop's odd detail, and that the planted thing is there when it should be
- lines copied from the prompt or repeated at another stop
- habits that sound like AI: groups of three, "not just X but Y", whispering walls, neat endings, clues that open alike. They are in `src/lib/hunts/writer/habits.ts`

A `must` note is never let through. A `should` note is about weak writing.

Each piece gets three tries. The second shows the writer its answer and the notes. The third starts again from nothing, because a small model keeps patching its own answer. After that, the best try with only `should` notes is used, and the report lists the notes. If every try has a `must` note, a person has to write the piece:

```bash
node scripts/write-hunt.mjs submit --run hunt-runs/first --piece clue-2 --answer mine.json --person
```

A person can also replace any piece of writing this way after it was accepted, then run `finish` again. The model never rewrites a person's words, and the readers aren't asked again.

## What it can't do

- Code compares words. A false claim made of true words gets past it, and the fact reader is a small model that misses things. **A person has to read each stop against its facts.**
- The fact reader runs before the judge. Lines rewritten after that (`rewrite-R`, `fix-N`) have only been through the code checks.
- The solver reads place names, not the campus. "Solved" means the clue fits that name better than the others.
- Nobody has walked it. The report lists what to check on foot.
- The judge finds the flattest line. It can't tell whether the hunt is good.

## Changing it

The prompts are in `src/lib/hunts/writer/prompts/`. Rules for all writing are stated once, in `house-rules.md`. `{{name}}` marks what code fills in. The examples are invented: never put a line from a real hunt there. The numbers are in `limits.ts`, and all are first guesses.
