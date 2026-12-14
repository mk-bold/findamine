# Findamine High-Leverage Feature Plan (UX, Co-op Learning & SDT Unlocks)

**Date:** 2026-12-12  
**Branch:** `feat/age-looks` (held off `main` until after Saturday's experiment cutover)  
**Owners:** Mark Keith & Tanner Nielson (co-author / RA)  
**Research & Theory Partner:** [Findamine Research](t3-thread://v2/cf2f78fe-e5f4-46b9-9e5b-efbbea74c52c/mcp:69a6d0c7-3227-4704-a9e9-16cd5c00b89a) — see [FINDAMINE_RESEARCH_LIBRARY.md](file:///Users/markkeith/dev/findamine-journal/docs/research/FINDAMINE_RESEARCH_LIBRARY.md) and [FINDAMINE_RESEARCH_PROGRAM.md](file:///Users/markkeith/dev/findamine-journal/docs/research/FINDAMINE_RESEARCH_PROGRAM.md)

---

## Why We Paused Extra Sprite/Emote Grinding

Custom 3D Trail Sprites (`Sprout`, `Solis`, `Rill`, `Luma`, `Comet`) and the `/looks-demo` studio establish the visual identity across age bands (`Explorer` <13, `Pulse` 13–17, `Field Guide` 18+). Continuing to generate dozens of idle/emote poses now has diminishing returns compared to three higher-leverage product + research investments:

1. **Ultra-Light Heads-Up Outdoor Hunt UX** (safe, low-cognitive-load transit)
2. **Co-op Teamwork Roles & Place-Based Retrieval Clues** (AIEM Socratic nudges + spaced Echoes)
3. **Curiosity & Teamwork-Tied Unlocks** (SDT-aligned mastery progression without coin-grind overjustification)

Every feature below is designed to ship behind `src/lib/services/randomization.ts` (`treatment_studies` / `treatment_dimensions`) so it simultaneously improves outdoor play and feeds a pre-registered RCT in [FINDAMINE_RESEARCH_PROGRAM.md](file:///Users/markkeith/dev/findamine-journal/docs/research/FINDAMINE_RESEARCH_PROGRAM.md).

---

## Item 1: Ultra-Light Heads-Up Outdoor Hunt UX (Audio-First / Haptic Transit)

### 1.1 Competitor & Prior-Art Comparison

| App | What It Does Well | Where It Falls Short for Outdoor Learning | Findamine's Differentiation |
|---|---|---|---|
| **Pokémon GO** | Ambient GPS discovery, community events | Screen-down walking hazards (Ayers et al., 2016); constant map/avatar/spawn clutter during transit | **Pocket / Heads-Up Transit Mode:** hides sprite studio, chat feeds, and dense cards while walking; uses audio + haptic proximity cues |
| **AllTrails** | High-contrast sunlight readability, clean elevation/waypoint focus | Pure navigation; zero learning scaffolding, co-op roles, or spaced retrieval | Combines AllTrails-grade outdoor legibility with arrival-triggered place-based challenges |
| **Seek by iNaturalist / Merlin Bird ID** | Observation-first outdoor attention; instant real-world focus | Solo experience; no structured team coordination or AI-literacy checks | Keeps eyes on physical landmarks, then adds co-op sensemaking and AI verification |
| **Goosechase / Actionbound** | Group scavenger hunts and mission lists | Forces players to stare at scrolling task lists and type/upload while moving | Separates **Transit** (heads-up compass/haptic) from **Arrival** (focused clue card) |

### 1.2 Architecture & UX Specification

* **Strict Two-State Play Loop (`src/app/(app)/play/[huntId]`):**
  1. **Transit State (Walking):**
     * **Visible UI only:** High-contrast distance/bearing indicator (`src/lib/services/hot-cold.ts`), current stop counter (e.g., `Stop 3 of 5`), one-tap **Quick-Ping** safety/pace bar (for co-op teams), and an **Audio/Haptic Beacon** toggle.
     * **Hidden during Transit:** Avatar/Sprite Studio customization, long chat history, badge grids, and multi-column leaderboards. Sprites appear only as a compact arrival/celebration moment—never as distracting walking animations.
     * **Audio & Haptic Cues:** Web Speech API / pre-bundled short chime + `navigator.vibrate` (and native Capacitor haptic/TTS bridge where wrapped) pulsing faster as players enter the stop geofence, so phones stay in pockets or at waist height until arrival.
  2. **Arrival State (Stationary at Landmark):**
     * Unlocks the **Observation Clue** card, `landmark-check.ts` verification, and optional **Teamwork Assist** drawer.
* **Tufte Minimalism & Outdoor Contrast:** Subtle borders (no heavy drop shadows behind peer cards), >= 44px touch targets, and sunlit WCAG contrast across `Explorer`, `Pulse` (Day/Night), and `Field Guide`.

### 1.3 Theory & RCT Mapping

* **Theories:**
  * **Cognitive Load Theory** (Sweller et al., 2019): Stripping decorative sprite/UI chrome during transit eliminates extraneous cognitive load so working memory stays free for physical navigation and environmental observation.
  * **Outdoor Safety & Mobile AR Overload** (Ayers et al., 2016; Dunleavy et al., 2009): Directly mitigates "heads-down" pedestrian distraction caused by screen-heavy location games.
* **Mapped Experiment (Priority #2 in `FINDAMINE_RESEARCH_PROGRAM.md`):**
  * **Arms:** `Audio/Haptic Minimal Transit` vs. `Standard Map` vs. `Rich 3D Companion Transit`
  * **Primary Outcomes:** Stop recall, walking time-on-screen telemetry (`behavioral_events`), perceived cognitive load (NASA-TLX), and outdoor safety check-ins.
  * **Target Venues:** *Computers & Education* / *ETR&D*.

---

## Item 2: Co-op Teamwork, Place-Based Retrieval Clues, AIEM Nudges & Spaced Echoes

### 2.1 Competitor & Prior-Art Comparison

| App | What It Does Well | Where It Falls Short | Findamine's Differentiation |
|---|---|---|---|
| **Goosechase / Scavify** | Team points, photo/text missions | Unstructured groups (free-riding); generic trivia not anchored to physical features; no AI literacy | **Structured Co-op Roles** + **Task-Integrated Embodiment** (must inspect real landmark) |
| **Actionbound** | Branching outdoor quizzes and GPS triggers | Direct answers/feedback; no Productive Struggle gate or post-hunt spaced retrieval | **AIEM Productive Struggle Gate** + **3d / 14d Echo Prompts** |
| **Duolingo / Quizlet** | Spaced repetition and adaptive hints | Screen-bound; often gives direct explanations or streaks that trigger anxiety | Anchors spaced retrieval ("Echoes") to **real places visited** and **peer observations** |

### 2.2 Architecture & UX Specification (4 Interlocking Modules)

1. **Structured Co-op Roles & Campfire Debrief (`src/components/social/team-chat.tsx`, `src/lib/services/class-norms.ts`):**
   * Before starting a team hunt, assign rotating roles (or auto-rotate per stop):
     * **Navigator:** Holds heads-up bearing/beacon and calls out arrival.
     * **Observer:** Leads physical landmark inspection and records the team's first unassisted observation.
     * **Checker (AI Reality-Check):** Evaluates any `Teamwork Assist` Socratic hint or flawed AI hypothesis against real-world evidence.
   * **Campfire Debrief:** At hunt completion, surface each teammate's contribution, `Pure Discovery` vs. `Teamwork Assist` solves, and one shared reflection prompt (wired cleanly after Tanner's PR #39 is rebased onto `mk-bold/main`).
   * **COPPA Enforcement:** Under-13 `Explorer` accounts use preset `QUICK_PINGS`, `PRESET_REACTIONS`, and `RESET_CHIPS` only—never free-text chat or open-ended LLM prompting.
2. **Task-Integrated Place-Based Clues (`src/lib/services/landmark-check.ts`):**
   * Require clues to reference *physical, verifiable properties* of the landmark (inscription, material, orientation, ecosystem, architecture) rather than location-triggered generic trivia that could be answered indoors from Wikipedia.
3. **AIEM Productive Struggle Gate & Socratic Nudges (`src/lib/services/findbot.ts`):**
   * **Step 1 (`Pure Discovery` attempt):** Players must submit an initial physical observation or hypothesis before any AI assist button unlocks.
   * **Step 2 (`Teamwork Assist` Socratic Nudge):** For 13+ (`Pulse` / `Field Guide`), `findbot.ts` gives a short Socratic question pointing back to the physical world—never the direct answer.
   * **Step 3 (`AI Reality-Check`):** On designated stops, the Sprite/Findbot presents a *plausible-but-flawed* claim about the landmark; players earn mastery credit by refuting it with physical evidence.
4. **Spaced Retrieval "Echo" Prompts (`src/lib/services/reengagement.ts`, `097_discovery_journal.sql`):**
   * Trigger lightweight 1-question **Echo** prompts at **Day 3** and **Day 14** tied to the player's own Discovery Journal entry and the physical landmark they visited, measuring **unassisted delayed retention**.

### 2.3 Theory & RCT Mapping

* **Theories & Verified Effects (`FINDAMINE_RESEARCH_LIBRARY.md`):**
  * **AI Engagement Model (AIEM) & Metacognitive Laziness:** Bastani et al. (2025) showed unguarded AI tutors boosted practice by `+48%` but caused a **`-17%` penalty** on subsequent unassisted exams; Fan et al. (2025) documented "metacognitive laziness." Findamine's Productive Struggle gate + Reality-Check directly test whether Socratic/attempt-first AI prevents that crutch penalty.
  * **Productive Failure (PS-I):** Sinha & Kapur (2021), $g = 0.36$ ($N = 166$ comparisons).
  * **Computer-Based Scaffolding:** Belland et al. (2017), $g = 0.46$.
  * **Cooperative Learning:** Kyndt et al. (2013), $g = 0.54$ for structured interdependence over unstructured groups.
  * **Embodied Learning $2 \times 2$ Taxonomy:** Skulmowski & Rey (2018) — high task-integration beats incidental location trivia.
  * **Spaced Retrieval / Testing Effect:** Adesope et al. (2017), $g = 0.61$; Cepeda et al. (2006).
* **Mapped Experiments (`FINDAMINE_RESEARCH_PROGRAM.md`):**
  * **Priority #1:** AIEM Socratic Nudges (`No AI` vs. `Socratic Sprite` vs. `Direct Explanation`)
  * **Priority #4:** Task-Integrated Embodiment (`Landmark-Dependent` vs. `Generic Location Trivia`)
  * **Priority #5:** Structured Co-op Roles (`Assigned Roles` vs. `Unstructured Group`)
  * **Priority #6:** Spaced Retrieval "Echo" Prompts (`3d + 14d Echo` vs. `No Follow-Up`)
  * **Target Venues:** *Computers & Education*, *BJET*, *JCAL*, *Journal of Educational Psychology*.

---

## Item 3: Curiosity & Teamwork-Tied Unlocks (SDT-Aligned Progression)

### 3.1 Competitor & Prior-Art Comparison

| App | Progression Mechanic | Behavioral / Psychological Risk | Findamine's Differentiation |
|---|---|---|---|
| **Duolingo** | Daily streaks, streak freezes, competitive XP leagues | Streak-loss anxiety, extrinsic compliance over curiosity | **Zero punitive streak loss**; progress never decays for taking days off |
| **Pokémon GO** | Randomized spawns, loot boxes/eggs, FOMO timers | Dark patterns / predatory monetization loops (Petrovskaya & Zendle, 2022) | **100% deterministic unlocks**; zero gacha, zero pay-to-skip |
| **Finch** | Gentle companion growth from self-care check-ins | Individualistic; not tied to academic concepts or co-op teamwork | Companion/Sprite unlocks and visual auras are earned directly through **curiosity & teamwork** |

### 3.2 Architecture & UX Specification (`src/lib/services/gamification.ts`, `src/lib/services/scoring-v2.ts`)

* **Unlock Triggers (Deterministic & Informational, Not Coin-Grind):**
  * **Curiosity Unlocks:** Solving stops via `Pure Discovery` (no AI assist), completing `AI Reality-Check` refutations, and answering Day 3 / Day 14 `Echo` retrieval prompts unlock Trail Sprite evolutions/auras and Discovery Journal stamps.
  * **Teamwork Unlocks:** Completing a hunt with balanced co-op role participation, sending helpful `Quick-Pings`, or contributing to a `Campfire Debrief` unlocks team Trail Badges and shared group frames.
* **No Active-Hunt Clutter:** Unlocks are celebrated *after* arrival/completion on the debrief & studio screens—never popping coin counters or FOMO timers during walking transit.
* **Age-Band Scaling:** `Explorer` (<13) sees warm storybook stamps & Trail Sprite poses; `Pulse` (13–17) sees sleek milestone badges & look palettes; `Field Guide` (18+) sees clean mastery/retention telemetry and field-journal stamps.

### 3.3 Theory & RCT Mapping

* **Theories:**
  * **Self-Determination Theory (SDT):** Supports **Autonomy** (choice of `Pure Discovery` vs. `Teamwork Assist`), **Competence** (informational mastery feedback), and **Relatedness** (co-op role unlocks), while avoiding the **overjustification effect** of controlling rewards/leaderboards (Deci et al., 1999; Sailer & Homner, 2020; Hanus & Fox).
* **Mapped Experiment (Priority #3 in `FINDAMINE_RESEARCH_PROGRAM.md`):**
  * **Arms:** `Informational Mastery Unlocks (Pure Discovery/Assist)` vs. `Points + Leaderboard` vs. `Control`
  * **Primary Outcomes:** 8–12 week voluntary play retention (testing Rodrigues et al.'s 4-week novelty decay), SDT/PENS need satisfaction, and delayed unassisted learning retention.
  * **Target Venues:** *Computers in Human Behavior*, *Computers & Education*.

---

## 4. Alignment & Coordination Notes for Tanner Nielson & His Agent

1. **Saturday Deploy & Branch Discipline:**
   * Keep `feat/age-looks` (in `/Users/markkeith/dev/findamine-journal`) **separate from `main`** until after Saturday's live experiment cutover.
   * Tanner's Draft PR #39 (`feat/mission-provenance-social-design`) must be **rebased onto `mk-bold/main` after Saturday**, preserving `093`–`096` and production cron config in `vercel.json`, and adding DB-level enforcement for under-13 chat restrictions.
2. **Migration Numbering Guardrail:**
   * Migration `097_discovery_journal.sql` is already claimed on `feat/age-looks`. Any new migrations for Co-op Roles, Echo Prompts, or SDT Unlocks must start at **`098_...`** (and coordinate numbers before merging to `main`).
3. **Experiment Feature Flagging & SUTVA Cluster Randomization:**
   * All three items ship behind `src/lib/services/randomization.ts` (`treatment_studies` / `treatment_dimensions`) + `src/lib/services/participant-conditions.ts` so every pilot/RCT arm logs clean `behavioral_events` and `surveys` without disrupting control/production hunts.
   * **SUTVA Requirement (from [FINDAMINE_PREREGISTRATION_SPECS.md](file:///Users/markkeith/dev/findamine-journal/docs/research/FINDAMINE_PREREGISTRATION_SPECS.md)):** Team/class hunts must randomize at the **`team_id` / `class_id` cluster level** for `transit_ux_mode`, `ai_scaffolding_mode`, and `coop_role_structure` so teammates never receive mixed arms and contaminate each other. Exact dimension keys and instruments (`clue_embodiment`, `spaced_echo_schedule`, `progression_framing`, Paas 1992, NASA-TLX, SDT/PENS) are owned in `FINDAMINE_PREREGISTRATION_SPECS.md`.
4. **Thread Division of Labor:**
   * **`App: Findamine`** (this workspace) owns **engineering architecture, UI/UX, mobile/emulator QA, and PRs**.
   * **[Findamine Research](t3-thread://v2/cf2f78fe-e5f4-46b9-9e5b-efbbea74c52c/mcp:69a6d0c7-3227-4704-a9e9-16cd5c00b89a)** owns **all ongoing literature searches, theory validation, citation verification, and RCT/efficacy evaluation** (monthly lit updates arrive on the 1st of each month).
   * **[Research: App UI & UX Design](t3-thread://v2/cf2f78fe-e5f4-46b9-9e5b-efbbea74c52c/mcp:51ec87e4-ccbd-4a42-ab2d-32e4f871e681)** owns cross-app UI/UX theory (`THEORY_CONTRACT.json`) and empirical design rules (`FM-01`–`FM-03`).

---

## 5. Gate 4 Empirically Validated UI/UX Rules (`FM-01`–`FM-03`)

Received from [Research: App UI & UX Design](t3-thread://v2/cf2f78fe-e5f4-46b9-9e5b-efbbea74c52c/mcp:51ec87e4-ccbd-4a42-ab2d-32e4f871e681) (`/Users/markkeith/.t3/projects/orchestration/research/app_ui_ux/THEORY_CONTRACT.json`):

1. **`FM-01` — Progressive Challenge Ramp with Non-Punitive Recovery:**
   * Dynamically scale difficulty to maintain the 70–85% flow band (`W4242883546`, `W4285389990`); provide hint/recovery paths (`Pure Discovery` vs. `Teamwork Assist`) that preserve streak dignity without coercive paywalls or variable-ratio dark patterns (`W3137377860`, FTC Dark Patterns).
2. **`FM-02` — One-Thumb Ergonomic Action Zone:**
   * Anchor all primary game actions, hints, and feedback pills in the lower 45% thumb-arc (`ThumbZone`, bottom controls in `HeadsUpTransitOverlay`); keep the top 25% strictly read-only for score/progress state (`PlayHud`, `ProximityPanel`). Enforce `>=44x44pt` touch targets with `>=8pt` spacing (WCAG 2.2 / Apple HIG). *(Follow-up: relocate `HeadsUpToggleButton` from the top HUD stack into the lower thumb-arc.)*
3. **`FM-03` — Immediate Dual-Channel Micro-Feedback:**
   * Pair visual state transitions (`<150ms`) with optional haptic/audio cues (`useHeatHaptics`, `useHeadsUpTransit`); never block next-turn input with modal celebration overlays.
