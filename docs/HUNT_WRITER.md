# Writing a hunt

One command plans a hunt, and a second checks what was written. In between, one writer (an AI agent or a person) writes the whole hunt in one go.

```bash
node scripts/write-hunt.mjs start --pack byu-provo --stops 5 --minutes 45 --seed 7
# the writer reads brief.md and saves writing.json in the folder it names
node scripts/write-hunt.mjs check hunt-runs/<key>
```

The script never calls an AI, the network or the database. To have an agent do it, ask: "Make me a hunt with `scripts/write-hunt.mjs`, following `docs/HUNT_WRITER.md`."

## For an agent

1. Run `start`. It takes every option of [`plan-hunt.mjs`](HUNT_PLANNER.md). Change the seed for different places.
2. Read `brief.md` and nothing else about the places. Write the **whole** hunt to `writing.json` yourself. Don't split it between agents or calls: hunts written in pieces lose their story.
3. Run `check`. Fix everything under "Must fix". Treat the rest as advice, and never make the writing worse for a score.
4. Read it once as a player: description, then primer, clue and challenge at each stop. Is the job always clear? Does the ending settle the story?
5. Show the person the hunt and the list of things to check on foot.
6. Import `hunt.json` as a draft only when the person asks ([HUNT_FILE_FORMAT.md](HUNT_FILE_FORMAT.md)).

Use the strongest model you have for step 2; it is one short piece of writing. In our trial a cheaper model scored 100 on both checks with a story whose culprit was never introduced.

Two lines in the report are expected. `fact-unverified` shows up when the right answer is reworded so players can't just match words; read the fact and decide. `on-site-share` can count a stop as answerable from home when its question names something to look at in an unusual way.

## What is in the folder

`hunt-runs/` is ignored by git. **This repo is public, so never commit a hunt you mean to use**: these files hold the answers.

| File | What it is |
|---|---|
| `brief.md` | Everything the writer may use, and the shape of `writing.json` |
| `plan.json`, `plan.txt` | The plan, for code and for people. They also hold notes for the person who walks the route |
| `writing.json` | The writer's words, and only those |
| `hunt.json` | The finished hunt file, made by `check` |

Places, pins, answers, sources, safety notes and times come from the plan. `writing.json` can't change them.

## What players see, and when

Description, then at each stop: primer, clue and hints, and after they arrive, the challenge. A primer that names the place spoils the clue, and `check` points that out. These hunts use `medium` map help: a hot/cold meter, but no map and no place name.

## What the checks can't tell you

They can't tell whether a hunt is funny, whether a clue can be solved, or whether something is still there. Read it, then walk it.
