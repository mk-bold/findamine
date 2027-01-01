# FindBot model choice

Decided 2026-11-14 by bake-off. Owner: Mark Keith.

## What changed

FindBot used to call OpenAI (`gpt-4o-mini`) and Anthropic (`claude-sonnet-4`) directly with two
separate keys. Every FindBot call now goes through OpenRouter with one key, `OPENROUTER_API_KEY`.

Each request sends `provider: { data_collection: "deny", zdr: true }`. OpenRouter then routes only
to providers that keep no prompts and do not train on them. If no such provider is up, the call
fails instead of falling back to one that does.

| Setting | Default | Override |
|---|---|---|
| Primary model | `openai/gpt-6-luna` | `FINDBOT_MODEL` |
| Fallback model | `anthropic/claude-haiku-5.5` | `FINDBOT_FALLBACK_MODEL` (`none` turns it off) |

The landmark photo check (`src/lib/services/landmark-check.ts`) still calls Anthropic directly and
stays off (`LANDMARK_PHOTO_CHECK` unset). It is not part of this change.

## The bake-off

Six models ran the same seven FindBot jobs three times each (21 calls per model): a level 2 and a
level 3 hint for a child, a level 3 hint for a teen, answer feedback, a module draft and a full
hunt draft. All inputs were invented. No student data was used.

Each reply was checked by script for: valid JSON, required fields present, the correct answer
being one of the options, at least three hints, no hint that gives away the answer, stops in
ascending order, and no invented primer IDs.

| Model | Passed | Cost per 1,000 calls | Median time | Problems |
|---|---|---|---|---|
| anthropic/claude-haiku-5.5 | 21/21 | $0.47 | 3.6 s | none |
| anthropic/claude-sonnet-5.5 | 21/21 | $7.72 | 4.3 s | none |
| openai/gpt-6-luna | 20/21 | $0.18 | 1.5 s | 1 hunt with stops out of order |
| deepseek/deepseek-v4.1-flash | 19/21 | $0.56 | 1.9 s | 2 invalid JSON |
| openai/gpt-4o-mini (the old default) | 17/21 | $0.15 | 3.2 s | revealed an answer once, 3 answers not among the options, 3 short hint lists |
| mistralai/mistral-small-3.2-24b-instruct | 17/21 | $0.07 | 1.2 s | revealed an answer once, invented a primer ID |

Three more models were dropped before scoring. `google/gemini-2.5-flash-lite` and
`qwen/qwen3.7-flash` had no zero-retention provider (404), and `openai/gpt-5-nano` returned empty
replies.

## Why Luna with a Haiku fallback

Luna passed everything that matters for children: no answer leaks, valid JSON every time, and
answers that match the options. Its one miss was stop order in a hunt draft, and a teacher reviews
and edits every hunt draft before it goes live. It costs about a third of Haiku and is twice as
fast.

Haiku is the fallback because it was the only cheap model with a perfect score. If Luna is down or
rate-limited, OpenRouter moves to Haiku inside the same request.

Sonnet also scored perfectly but costs about 44 times as much as Luna. It is not worth it for these
jobs.

## Writing whole hunts

"Write with AI" in the new builder doesn't use FindBot's model. It writes a whole hunt in one call, and the story is the point.

| Setting | Default | Override |
|---|---|---|
| Model | `anthropic/claude-opus-5.5` | `HUNT_WRITER_MODEL` |
| Fallback | `anthropic/claude-sonnet-5.6` | none |

Chosen 2027-01-01. In our trials a cheap model scored as well on the checker with a weaker story, so a person has to judge this one, not a script. Opus 5.6 is newer, but on that day it had no provider with zero data retention, and every call here asks for one.

A hunt is one call, or two when the first breaks a rule. At the day's prices ($4 in and $20 out per million tokens) 16,000 output tokens, the most one call may use, cost 32 cents. Each person gets 10 tries a day.

How the brief was tested, on 2027-01-01. Hunts were written for invented places by Opus with the brief in `writer-brief.ts`, by Sonnet with the same brief, and by Opus with only the places and the output format. Opus judges ranked them without knowing which was which, and each saw them in a different order.

| | First of three | Ranked above plain Opus |
|---|---|---|
| Opus with the brief | 6 of 6 | 6 of 6 |
| Sonnet with the brief | 0 of 6 | 3 of 6 (all three on one set of places, none on the other) |
| Plain Opus | 0 of 6 | |

That is two sets of places and three judges each, so treat it as a good sign and not proof. The brief had lost the two rounds before it, and was rewritten each time from what the judges said. Haiku with an older brief lost to plain Opus "by a mile", even when it wrote three hunts and mended the best one. Run a test like this again before changing the brief or the model.

It is sent the place names, the builder's notes, safety notes and idea, and their own writing when they ask to keep it. It is not sent pins or anything about the person.

Each try may take 140 seconds and isn't retried. The route's `maxDuration` of 300 covers both, and `hunt-ai-writing.test.ts` checks that.

## When to rerun

Rerun the bake-off before changing `FINDBOT_MODEL`, when a model in the table is retired, or once a
year. Keep the same checks so the results stay comparable.

## Reasoning effort and time limits

On 2026-12-01 "Build with AI" on findamine.app failed with a 504. The OpenRouter log showed why. GPT-6 Luna wrote 1,071 output tokens, and 885 of them were hidden reasoning, so only about 186 tokens of the hunt JSON came out before the route's 30 second limit ran out. Vercel stopped the function and returned a 504. The key and the credit were fine.

Three settings now keep that from happening again:

- FindBot asks every model for low reasoning effort (`reasoning: { effort: "low" }`). FindBot's jobs are short JSON and hint replies, so long hidden reasoning only costs time and tokens.
- Each call has its own time limit: 45 seconds for short jobs (hints, clues, feedback, content, pairings) and 75 seconds for the two long ones (`recommendHunt` and `generateModule`). The OpenAI SDK retries once. The values live in `FINDBOT_TIMEOUT_MS` and `FINDBOT_MAX_RETRIES` in `src/lib/services/findbot.ts`.
- Every AI route sets `export const maxDuration` higher than its worst case (time limit times two attempts): 180 seconds for `recommend-hunt` and `generate-module`, 120 seconds for the rest. When the model is slow, FindBot gives up first and the creator sees the clean "AI unavailable" message instead of a 504.

`src/__tests__/findbot-honesty.test.ts` checks all three. It fails if a route's `maxDuration` is not longer than its time limit times the number of attempts, so raise `maxDuration` whenever you raise a timeout or the retry count.
