# Findamine Pre-Registration & Measurement Instrument Specs

**Date:** 2026-12-12  
**Owner:** [Findamine Research](t3-thread://v2/cf2f78fe-e5f4-46b9-9e5b-efbbea74c52c/mcp:69a6d0c7-3227-4704-a9e9-16cd5c00b89a)  
**Engineering Partner:** `findamine` (`import:claudeAgent:f800e308-a036-4fe6-aa1e-4efcc3f722ec`)  
**Companion Docs:** [HIGH_LEVERAGE_FEATURE_PLAN.md](file:///Users/markkeith/dev/findamine-journal/docs/HIGH_LEVERAGE_FEATURE_PLAN.md), [FINDAMINE_RESEARCH_PROGRAM.md](file:///Users/markkeith/dev/findamine-journal/docs/research/FINDAMINE_RESEARCH_PROGRAM.md)

---

## 1. Critical Methodological Guardrail: Unit of Randomization & SUTVA

`src/lib/services/randomization.ts` performs stratified least-filled-cell minimization over joint factorial cells (`age_band`, `school_id`, `class_id`). Before launching any study below:

1. **Cluster Assignment for Co-op & Class Hunts:** If teammates on the same hunt are assigned to *different* arms of **Co-op Roles**, **Transit UX**, or **AIEM Nudges**, **SUTVA (Stable Unit Treatment Value Assumption) is violated** via cross-arm contamination (teammates see each other's screens, hear each other's audio cues, or share hints).
   * **Rule:** For any team or classroom hunt, randomize at the **`class_id` or `team_id` cluster level** (all members of a team/section receive the same arm) and account for cluster ICC in mixed-effects analysis. Reserve individual-level randomization strictly for solo/family hunts.
2. **Keep Studies Orthogonal Where Needed:** Do not cross all 6 dimensions simultaneously in one pilot ($3 \times 3 \times 3 \times 2 \times 2 \times 2 = 216$ cells). Run **2-to-3 focused studies** in sequence or across separate cohorts so cell $n$ stays powered.

---

## 2. Pre-Registration Specifications by High-Leverage System

### System 1: Ultra-Light Heads-Up Outdoor Hunt UX (Priority #2 RCT)
* **Dimension Name:** `transit_ux_mode`
* **Levels:** `["audio_haptic_minimal", "standard_map", "rich_3d_companion"]`
* **Stratification:** `["age_band", "class_id"]` (cluster by `team_id` when played in groups)
* **Hypotheses:**
  * **H1a (Cognitive Load):** `audio_haptic_minimal` will yield lower extraneous cognitive load than `rich_3d_companion` and `standard_map`.
  * **H1b (Safety / Heads-Up Behavior):** `audio_haptic_minimal` will reduce walking screen-on time (`behavioral_events` in Transit State) without hurting arrival accuracy.
  * **H1c (Learning):** `audio_haptic_minimal` will produce equal or higher immediate and delayed stop recall than `rich_3d_companion` (testing split-attention; Sweller et al., 2019).
* **Measurement Instruments:**
  1. **Paas (1992) Mental Effort Scale:** Single-item 9-point Likert ("How much mental effort did navigating to the stops require?", 1 = *very, very low* to 9 = *very, very high*) at hunt wrap-up (ultra-low friction for mobile).
  2. **NASA-TLX (Short Form, 3–6 subscales, 0–100):** Mental Demand, Physical Demand, Effort, Frustration (for `Pulse` 13–17 and `Field Guide` 18+ cohorts).
  3. **Behavioral Telemetry (`behavioral_events`):** `transit_screen_active_ms`, `transit_distance_m`, `arrival_time_ms`, `audio_beacon_toggles`, `quick_ping_count`.
  4. **Stop Recall:** Immediate post-hunt 3-item unassisted landmark recall score (0–100%).

---

### System 2A: AIEM Socratic Nudges & Reality-Check (Priority #1 RCT — Highest Impact)
* **Dimension Name:** `ai_scaffolding_mode`
* **Levels:** `["no_ai", "socratic_ps_i", "direct_explanation"]`
* **Stratification:** `["age_band", "school_id", "class_id"]` (exclude <13 `Explorer` from open-ended LLM chat; use pre-authored Socratic/Reality-Check cards for <13)
* **Hypotheses:**
  * **H2a (Practice vs. Unassisted Penalty):** Replicating Bastani et al. (2025) in outdoor fieldwork, `direct_explanation` will boost in-hunt stop scores during practice, **but underperform `socratic_ps_i` and `no_ai` on unassisted delayed transfer/Echo recall**.
  * **H2b (AI Calibration):** `socratic_ps_i` + AI Reality-Check stops will yield higher **false-claim refutation accuracy** than `direct_explanation`.
* **Measurement Instruments:**
  1. **In-Hunt Mastery:** `Pure Discovery` rate (% stops solved without hint) vs. `Teamwork Assist` rate.
  2. **AI Reality-Check Accuracy:** Proportion of flawed Sprite claims correctly refuted using physical landmark evidence (0–1).
  3. **Unassisted Transfer & Delayed Echo (`Day 3` & `Day 14`):** Unassisted 1-item recall/transfer prompt per hunt (no AI hints available).
  4. **Self-Regulated Learning / Metacognitive Check:** 3-item short scale on perceived effort and reliance (adapted for age band).

---

### System 2B: Task-Integrated Embodiment & Structured Co-op Roles (Priorities #4 & #5)
* **Dimension 4 (`clue_embodiment`):** `["landmark_integrated", "generic_location_trivia"]`
* **Dimension 5 (`coop_role_structure`):** `["assigned_rotating_roles", "unstructured_group"]`
* **Hypotheses:**
  * **H4:** `landmark_integrated` clues will outperform `generic_location_trivia` on Day 3 / Day 14 Echo retention (Skulmowski & Rey, 2018).
  * **H5:** `assigned_rotating_roles` (`Navigator`, `Observer`, `Checker`) will improve group achievement, equity of contribution (Gini/variance of `behavioral_events` across teammates), and SDT Relatedness (Kyndt et al., 2013, $g = 0.54$).
* **Measurement Instruments:**
  1. **Contribution Equity:** Within-team variance of stop submissions, `Quick-Pings`, and `Campfire Debrief` contributions.
  2. **Spaced Retention:** Day 3 & Day 14 Echo accuracy.
  3. **Relatedness Subscale:** 3–4 items from PENS / IMI (see System 3 below).

---

### System 2C: Spaced Retrieval "Echo" Prompts (Priority #6)
* **Dimension Name:** `spaced_echo_schedule`
* **Levels:** `["echo_3d_14d", "no_followup"]`
* **Primary Outcome:** Unassisted **Day 30** retention quiz score (Adesope et al., 2017, $g = 0.61$; Cepeda et al., 2006).

---

### System 3: Curiosity & Teamwork-Tied Unlocks (Priority #3 RCT)
* **Dimension Name:** `progression_framing`
* **Levels:** `["sdt_mastery_unlocks", "points_leaderboard", "minimal_control"]`
* **Hypotheses:**
  * **H3a (Overjustification & Well-Being):** `sdt_mastery_unlocks` will maintain higher intrinsic motivation, autonomy, and competence than `points_leaderboard` over 8–12 weeks (Deci et al., 1999; Hanus & Fox, 2015; Howard et al., 2021).
  * **H3b (Novelty Decay):** `points_leaderboard` will show a sharper engagement drop after Week 4 (Rodrigues et al., 2022) than `sdt_mastery_unlocks`.
* **Measurement Instruments:**
  1. **SDT / PENS Need Satisfaction (Ryan, Rigby, & Przybylski, 2006):** 9 items total (3 Autonomy, 3 Competence, 3 Relatedness), 7-point Likert for 13+ (`Pulse`/`Field Guide`); simplified 3-item 5-point smiley/star scale for <13 (`Explorer`). Administered at **Week 1 (baseline)**, **Week 4 (novelty checkpoint)**, and **Week 8–12 (familiarization checkpoint)**.
  2. **Longitudinal Retention Telemetry:** Weekly voluntary hunt starts (excluding instructor-assigned mandatory hunts), `Discovery Journal` entries per week, and churn rate.

---

## 3. A Priori Power & Analysis Standards

* **Target Sample Size:** Based on empirical meta-analytic effect sizes ($d \approx 0.34$–$0.61$ for scaffolding, co-op, and retrieval; $d \approx -0.35$ for extrinsic reward erosion), target **$n \ge 64$–$130$ independent units per arm** (at 80% power, $\alpha = .05$, two-tailed). For clustered classroom/team designs, inflate $N$ by the design effect $1 + (\bar{m} - 1)\rho$ (assuming $\rho \approx 0.05$–$0.15$).
* **Primary Analysis:** Linear / generalized linear mixed-effects models (`lme4` / `statsmodels`) with random intercepts for `school_id` / `class_id` / `team_id`, adjusting for baseline covariates (`age_band`, pre-test score).
* **Multiple-Testing Control:** Holm-Bonferroni correction across primary hypotheses within each study; exploratory outcomes labeled explicitly.
* **Graduation / Sunset Decision:**
  * **Graduate to default:** Statistically significant (or non-inferior for safety/UX) positive effect on primary learning/safety outcome **AND** no significant negative effect on SDT need satisfaction or walking safety.
  * **Sunset / Redesign:** Any arm showing negative unassisted recall (e.g., AI crutch), increased walking screen-on distraction, or declining SDT autonomy/competence is retired immediately.
