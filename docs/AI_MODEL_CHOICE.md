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

## When to rerun

Rerun the bake-off before changing `FINDBOT_MODEL`, when a model in the table is retired, or once a
year. Keep the same checks so the results stay comparable.
