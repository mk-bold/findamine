<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Project home

Mark Keith's accounts (`mk-bold`) are the only live home for Findamine. Do all work against these:

| Asset | Where |
|---|---|
| Code | `github.com/mk-bold/findamine`, default branch `main`. The repo is **public**: no secrets, player data or unpatched security details in code, docs, issues or PRs. |
| Site | https://findamine.app (Mark's Vercel team) |
| Database, auth, storage | Supabase project `nrqaggncrqsrebllsrkm` in the `mk-bold's Org` organization. It holds real players' data. |
| Mobile apps | Capacitor wrappers, bundle `app.findamine`. They load the live site, so web changes reach them without a new build. See `docs/ios-build-on-mac.md` and `docs/android-build.md`. |

Retired. Never deploy or push there:

- `tannernielson27/Findamine_Tanner` and `tannernielson27/Findamine` on GitHub.
- The `findamine-tanner` Vercel project. It only redirects to findamine.app for app builds 1.0 and 1.1. Keep that redirect, and keep the host in `src/lib/native/app-hosts.ts`, until those builds are gone.
- Supabase project `degpwpoehdrinkgwhfih`, the original database.

Some older scripts (`scripts/deploy-st-george-hunts.sh`, `scripts/load-test/`) still use the old names; check their targets before running them.

Reading the live database: if the Supabase MCP connector can't see the project, the Supabase CLI can be used instead. Keep it read-only and don't pull personal data you don't need:

```bash
npx supabase db query --linked --project-ref nrqaggncrqsrebllsrkm "SET TRANSACTION READ ONLY; select ..."
```

If a tool can't see these projects, it is signed in to the wrong organization. Say so; don't switch to another project.

## Shipping

- Branch from `origin/main` and open a PR to `mk-bold/findamine`. Don't push to `main` directly.
- **Merging to `main` deploys to production.** `.github/workflows/deploy-prebuilt.yml` builds on GitHub Actions and uploads to Vercel; Vercel's own git deploys are off (`vercel.json`). The workflow's `paths-ignore` list says which changes don't deploy (docs, `supabase/`, `scripts/`, native folders, tests).
- Previews are manual: `gh workflow run deploy-preview.yml --ref <branch>`.
- **A deploy does not apply migrations.** Add the next numbered file in `supabase/migrations/`, and get it applied to the live database before merging code that needs it. Compare the two with `npx supabase migration list --linked --project-ref nrqaggncrqsrebllsrkm`; they matched, 001–103, on 2026-12-31. If you apply a file any way other than `supabase db push`, record it under its filename number (`npx supabase migration repair --status applied 104 ...`) so the history stays true.
- Writing to the live database (migrations, seeds, fixes) needs an explicit go-ahead from a maintainer each time.

## Commands

```bash
npm ci
npm run dev
npx tsc --noEmit && npm run lint && npm test && npm run build   # before every PR
```

Environment variables live in Vercel and in a git-ignored `.env.local`. Never commit or print their values.

## Code map

- `src/app/api/v1/`: API routes. Check auth with `getAuthUser` and `requireRole` from `src/lib/utils/api-auth.ts`. The server enforces every rule; hiding a button is not access control.
- `src/lib/`: business rules, kept pure where possible so the browser and server share them. Tests are in `src/__tests__/`.
- `src/proxy.ts`: session refresh (this Next.js version's replacement for middleware).
- Hunts: `src/lib/hunts/`, `src/lib/play/`, `src/components/hunts/`, `src/app/(app)/dashboard/hunts/`.
- Making a hunt: follow `docs/HUNT_WRITER.md` (`scripts/write-hunt.mjs`).
- The new builder is `src/lib/hunts/workspace/` and `src/components/hunts/workspace/`, for admins only until `FINDAMINE_HUNT_WORKSPACE_ENABLED=1`. Hunts made in it must be walked before they can be published (`src/lib/hunts/walk.ts`, migration 105). The builder's notes in `hunt_stop_walks` can hold answers: never send them to players.
- Data model: a `hunts` row has ordered `finds` (stops). Each find points to a `locations` row, a `tasks` row (the challenge) and an optional `primers` row. Cloned hunts share those rows, so replace them instead of editing them in place.
- AI: `src/lib/services/findbot.ts`, through OpenRouter with zero data retention. Read `docs/AI_MODEL_CHOICE.md` before changing models. Writing a whole hunt in the builder (`src/lib/services/hunt-writer.ts`) uses a stronger model and needs Creator Pro (`src/lib/billing/creator-pro.ts`).
- Stop safety: `src/lib/safety/`. Never bypass the OpenStreetMap pin check, the publish checklist or hunt review.
- Some features ship off, behind `FINDAMINE_*_ENABLED` environment variables.

## Outbound email sender

Every outbound email from this app (auth or transactional) must use `"Findamine" <no-reply@findamine.app>` as the sender, never Supabase's default sender or an unbranded address.
